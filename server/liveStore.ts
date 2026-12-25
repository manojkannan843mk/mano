import crypto from 'node:crypto';
import type {
  ChatMessage,
  CricketMatch,
  LeaderboardEntry,
  PredictionRecord,
} from '../src/types/cricket';
import { buildLeaderboard, resolvePredictionOutcome } from '../src/utils/cricket';
import {
  NEXT_OVER_BUCKET_OPTIONS,
  getOverPredictionWindow,
  isOverStarted,
} from '../src/utils/predictions';
import { createInitialChatMessages, createInitialLeaderboard } from './sampleData';

export interface LiveParticipant {
  userId: string;
  name: string;
  favoriteTeam: string;
  points: number;
  predictionsTotal: number;
  predictionsWon: number;
  streak: number;
  avatarUrl?: string;
}

export interface RateLimitCheck {
  allowed: boolean;
  retryAfterSec?: number;
  error?: string;
}

const MAX_MESSAGES_PER_WINDOW = 4;
const RATE_WINDOW_MS = 10_000;
const MIN_COOLDOWN_MS = 1_500;
const DEFAULT_STARTING_POINTS = 1000;

function nowIst(): string {
  return (
    new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }) + ' IST'
  );
}

class LiveMatchStore {
  private chatByMatch = new Map<string, ChatMessage[]>();
  private chatRateBuckets = new Map<string, number[]>();
  private predictions: PredictionRecord[] = [];
  private participants = new Map<string, LiveParticipant>();

  constructor() {
    // Seed initial realistic leaderboard fans
    for (const row of createInitialLeaderboard()) {
      this.participants.set(row.userId, {
        userId: row.userId,
        name: row.name,
        favoriteTeam: row.favoriteTeam,
        points: row.points,
        predictionsTotal: row.predictionsTotal,
        predictionsWon: row.predictionsWon,
        streak: row.streak,
        avatarUrl: row.avatarUrl,
      });
    }

    // Seed initial friendly messages on demo match
    const sampleChats = createInitialChatMessages().slice(0, 4).map((m, idx) => ({
      ...m,
      id: `demo_chat_seed_${idx + 1}`,
      matchId: 'demo',
    }));
    this.chatByMatch.set('demo', sampleChats);
  }

  // --- Rate limiting for Fan Chat ---
  public checkChatRateLimit(senderKey: string): RateLimitCheck {
    const now = Date.now();
    const history = (this.chatRateBuckets.get(senderKey) ?? []).filter(
      (ts) => now - ts < RATE_WINDOW_MS,
    );

    if (history.length > 0) {
      const lastTs = history[history.length - 1];
      const elapsed = now - lastTs;
      if (elapsed < MIN_COOLDOWN_MS) {
        const retryAfterSec = Math.max(1, Math.ceil((MIN_COOLDOWN_MS - elapsed) / 1000));
        return {
          allowed: false,
          retryAfterSec,
          error: `Please wait ${retryAfterSec}s before sending another message.`,
        };
      }
    }

    if (history.length >= MAX_MESSAGES_PER_WINDOW) {
      const oldest = history[0];
      const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
      return {
        allowed: false,
        retryAfterSec,
        error: `Rate limit reached (${MAX_MESSAGES_PER_WINDOW} messages per 10s). Try again in ${retryAfterSec}s.`,
      };
    }

    return { allowed: true };
  }

  public recordChatSend(senderKey: string): void {
    const now = Date.now();
    const history = (this.chatRateBuckets.get(senderKey) ?? []).filter(
      (ts) => now - ts < RATE_WINDOW_MS,
    );
    history.push(now);
    this.chatRateBuckets.set(senderKey, history);
  }

  // --- Real-time Fan Chat ---
  public getChatMessages(matchId: string): ChatMessage[] {
    return this.chatByMatch.get(matchId) ?? [];
  }

  public addChatMessage(params: {
    matchId: string;
    userId: string;
    userName: string;
    teamSupport: string;
    text: string;
    avatarUrl?: string;
  }): ChatMessage {
    const msg: ChatMessage = {
      id: `chat_${crypto.randomBytes(6).toString('hex')}`,
      matchId: params.matchId,
      userId: params.userId,
      userName: params.userName.slice(0, 48),
      teamSupport: params.teamSupport.slice(0, 8),
      text: params.text.slice(0, 280),
      timestamp: nowIst(),
      likes: 0,
      avatarUrl: params.avatarUrl,
    };
    const existing = this.chatByMatch.get(params.matchId) ?? [];
    const next = [...existing, msg].slice(-100);
    this.chatByMatch.set(params.matchId, next);
    return msg;
  }

  public likeChatMessage(matchId: string, messageId: string): ChatMessage | null {
    const list = this.chatByMatch.get(matchId);
    if (!list) return null;
    const target = list.find((m) => m.id === messageId);
    if (!target) return null;
    target.likes += 1;
    return { ...target };
  }

  public deleteChatMessage(
    matchId: string,
    messageId: string,
    requesterId: string,
    isAdmin: boolean,
  ): { ok: true } | { ok: false; status: number; error: string } {
    const list = this.chatByMatch.get(matchId);
    if (!list) return { ok: false, status: 404, error: 'Message not found.' };
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) return { ok: false, status: 404, error: 'Message not found.' };
    if (list[idx].userId !== requesterId && !isAdmin) {
      return { ok: false, status: 403, error: 'Only the author or an admin can delete this message.' };
    }
    list.splice(idx, 1);
    return { ok: true };
  }

  // --- Participants & Leaderboard ---
  public ensureParticipant(
    userId: string,
    name: string,
    favoriteTeam = 'IND',
    avatarUrl?: string,
  ): LiveParticipant {
    const existing = this.participants.get(userId);
    if (existing) {
      existing.name = name || existing.name;
      existing.favoriteTeam = favoriteTeam || existing.favoriteTeam;
      if (avatarUrl) existing.avatarUrl = avatarUrl;
      return existing;
    }
    const created: LiveParticipant = {
      userId,
      name: name || 'Fan',
      favoriteTeam: favoriteTeam || 'IND',
      points: DEFAULT_STARTING_POINTS,
      predictionsTotal: 0,
      predictionsWon: 0,
      streak: 0,
      avatarUrl,
    };
    this.participants.set(userId, created);
    return created;
  }

  public getParticipant(userId: string): LiveParticipant | null {
    return this.participants.get(userId) ?? null;
  }

  public getLeaderboard(): LeaderboardEntry[] {
    const entries: LeaderboardEntry[] = Array.from(this.participants.values()).map((p) => ({
      userId: p.userId,
      name: p.name,
      favoriteTeam: p.favoriteTeam,
      points: p.points,
      predictionsTotal: p.predictionsTotal,
      predictionsWon: p.predictionsWon,
      accuracy:
        p.predictionsTotal > 0
          ? Math.round((p.predictionsWon / p.predictionsTotal) * 100)
          : 0,
      streak: p.streak,
      avatarUrl: p.avatarUrl,
    }));
    return buildLeaderboard(entries);
  }

  // --- Over Bucket Predictions (0-5, 6-10, 11+) ---
  public getPredictions(matchId?: string, userId?: string): PredictionRecord[] {
    return this.predictions
      .filter((p) => (matchId ? p.matchId === matchId : true))
      .filter((p) => (userId ? p.userId === userId : true))
      .slice(0, 100);
  }

  public placeOverPrediction(params: {
    match: CricketMatch;
    userId: string;
    userName: string;
    favoriteTeam?: string;
    avatarUrl?: string;
    pickId: string;
    targetOverNumber?: number;
    stakePoints?: number;
  }):
    | { ok: true; prediction: PredictionRecord; participant: LiveParticipant; leaderboard: LeaderboardEntry[] }
    | { ok: false; status: number; error: string } {
    const { match, userId, userName, pickId } = params;
    const windowState = getOverPredictionWindow(match);

    if (!windowState.open) {
      return {
        ok: false,
        status: 409,
        error: windowState.reason || 'Over predictions are currently locked.',
      };
    }

    const requestedOver =
      typeof params.targetOverNumber === 'number' && Number.isInteger(params.targetOverNumber)
        ? params.targetOverNumber
        : windowState.targetOverNumber;

    // Enforce lock once an over starts (>= 1 legal ball bowled in that over)
    if (isOverStarted(match, requestedOver)) {
      return {
        ok: false,
        status: 409,
        error: `Over ${requestedOver} has already started and is locked. Predict Over ${windowState.targetOverNumber} instead.`,
      };
    }

    if (requestedOver !== windowState.targetOverNumber) {
      return {
        ok: false,
        status: 409,
        error: `Predictions are open for Over ${windowState.targetOverNumber} right now.`,
      };
    }

    const option = NEXT_OVER_BUCKET_OPTIONS.find((o) => o.id === pickId);
    if (!option) {
      return {
        ok: false,
        status: 400,
        error: 'Select a valid bucket: 0-5 Runs, 6-10 Runs, or 11+ Runs.',
      };
    }

    const targetRef = `Over ${requestedOver}`;
    const alreadyExists = this.predictions.some(
      (p) =>
        p.userId === userId &&
        p.matchId === match.id &&
        p.market === 'next_over' &&
        p.targetRef === targetRef,
    );
    if (alreadyExists) {
      return {
        ok: false,
        status: 409,
        error: `You already locked your prediction for ${targetRef}. Only one prediction per user per over is allowed.`,
      };
    }

    const participant = this.ensureParticipant(
      userId,
      userName,
      params.favoriteTeam ?? 'IND',
      params.avatarUrl,
    );
    const stake = Math.max(25, Math.min(500, Math.floor(params.stakePoints ?? 100)));
    if (participant.points < stake) {
      return {
        ok: false,
        status: 400,
        error: `Not enough points (${participant.points} available, need ${stake}).`,
      };
    }

    participant.points -= stake;

    const record: PredictionRecord = {
      id: `pred_${crypto.randomBytes(6).toString('hex')}`,
      userId,
      userName: participant.name,
      matchId: match.id,
      matchLabel: `${match.teamB.shortName} vs ${match.teamA.shortName}`,
      market: 'next_over',
      pickId: option.id,
      pickLabel: option.label,
      stakePoints: stake,
      multiplier: option.multiplier,
      potentialPoints: Math.round(stake * option.multiplier),
      awardedPoints: 0,
      targetRef,
      status: 'pending',
      createdAt: nowIst(),
    };

    this.predictions.unshift(record);
    return {
      ok: true,
      prediction: record,
      participant: { ...participant },
      leaderboard: this.getLeaderboard(),
    };
  }

  public settleCompletedOver(
    match: CricketMatch,
    completedOverNumber: number,
    runsInOver: number,
  ): { settled: PredictionRecord[]; leaderboard: LeaderboardEntry[] } {
    const targetRef = `Over ${completedOverNumber}`;
    const settled: PredictionRecord[] = [];

    for (const pred of this.predictions) {
      if (
        pred.matchId === match.id &&
        pred.market === 'next_over' &&
        pred.status === 'pending' &&
        pred.targetRef === targetRef
      ) {
        const outcome = resolvePredictionOutcome(pred, {
          eventType: 'run',
          runsScored: runsInOver,
          overRuns: runsInOver,
        });

        pred.status = outcome.won ? 'won' : 'lost';
        pred.awardedPoints = outcome.awardedPoints;
        pred.resolvedAt = nowIst();
        pred.resolutionNote = `${targetRef} finished with ${runsInOver} run${runsInOver === 1 ? '' : 's'}. ${outcome.note}`;

        const participant = this.participants.get(pred.userId);
        if (participant) {
          participant.predictionsTotal += 1;
          if (outcome.won) {
            participant.points += outcome.awardedPoints;
            participant.predictionsWon += 1;
            participant.streak += 1;
          } else {
            participant.streak = 0;
          }
        }
        settled.push({ ...pred });
      }
    }

    return {
      settled,
      leaderboard: this.getLeaderboard(),
    };
  }

  public resetDemoPredictions(): void {
    // Refund stake points for any unsettled pending demo predictions before clearing
    for (const pred of this.predictions) {
      if (pred.matchId === 'demo' && pred.status === 'pending') {
        const participant = this.participants.get(pred.userId);
        if (participant) {
          participant.points += pred.stakePoints;
        }
      }
    }
    this.predictions = this.predictions.filter((p) => p.matchId !== 'demo');
  }
}

export const liveStore = new LiveMatchStore();
