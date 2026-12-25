import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {
  BALL_SIMULATION_DECK,
  PREDICTION_OPTIONS,
  createInitialChatMessages,
  createInitialLeaderboard,
  createInitialMatches,
  createInitialPredictions,
} from './server/sampleData';
import { demoSimulator } from './server/demoSimulator';
import {
  attachSocketHub,
  broadcastChatDelete,
  broadcastChatLike,
  broadcastChatMessage,
  broadcastLeaderboard,
  broadcastPredictionCreated,
  getRoomConnectedCount,
} from './server/socketHub';
import { liveStore } from './server/liveStore';
import { moderateFanChatMessage } from './server/moderation';
import {
  authenticateUser,
  createDemoSession,
  getAllUsersForLeaderboard,
  getStoredUserById,
  getUserByToken,
  registerUser,
  revokeToken,
} from './server/auth';
import {
  GeminiApiError,
  askTheMatchAI,
  generateBallCommentaryAI,
  generateInningsSummaryAI,
  getCachedInningsSummary,
} from './server/gemini';
import { sanitizeUserQuestion } from './src/utils/aiContext';
import {
  buildLeaderboard,
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  resolvePredictionOutcome,
} from './src/utils/cricket';
import type {
  BallEvent,
  ChatMessage,
  CricketMatch,
  LeaderboardEntry,
  PredictionMarket,
  PredictionRecord,
} from './src/types/cricket';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));

// In-memory store backed by realistic sample data
const matches: CricketMatch[] = createInitialMatches();
const chatMessages: ChatMessage[] = createInitialChatMessages();
const staticLeaderboard: LeaderboardEntry[] = createInitialLeaderboard();
const predictions: PredictionRecord[] = createInitialPredictions();
const simCounters = new Map<string, number>();

function currentTimeIst(): string {
  return (
    new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }) + ' IST'
  );
}

function getMergedLeaderboard(): LeaderboardEntry[] {
  const map = new Map<string, LeaderboardEntry>();
  for (const row of liveStore.getLeaderboard()) {
    map.set(row.userId, { ...row });
  }
  for (const row of staticLeaderboard) {
    if (!map.has(row.userId)) {
      map.set(row.userId, { ...row });
    }
  }
  for (const u of getAllUsersForLeaderboard()) {
    const total = u.predictionsTotal;
    const won = u.predictionsWon;
    map.set(u.id, {
      userId: u.id,
      name: u.name,
      favoriteTeam: u.favoriteTeam,
      points: u.points,
      predictionsTotal: total,
      predictionsWon: won,
      accuracy: total > 0 ? Math.round((won / total) * 100) : 0,
      streak: u.streak,
      avatarUrl: u.avatarUrl,
    });
  }
  return buildLeaderboard(Array.from(map.values()));
}

function findMatch(id: string): CricketMatch | undefined {
  if (id === 'demo') return demoSimulator.getMatch();
  return matches.find((m) => m.id === id);
}

// --- Auth Routes ---
app.post('/api/auth/signup', (req: Request, res: Response) => {
  const { name, email, password, favoriteTeam } = req.body ?? {};
  if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Name, email, and password are required.' });
    return;
  }
  const result = registerUser({
    name,
    email,
    password,
    favoriteTeam: typeof favoriteTeam === 'string' ? favoriteTeam : 'IND',
  });
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json(result);
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  const result = authenticateUser(email, password);
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result);
});

app.post('/api/auth/demo', (_req: Request, res: Response) => {
  const session = createDemoSession();
  res.json(session);
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  revokeToken(req.headers.authorization);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const user = getUserByToken(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Not signed in.' });
    return;
  }
  res.json({ user });
});

// --- Match Routes ---
app.get('/api/matches', (_req: Request, res: Response) => {
  res.json({
    matches: [demoSimulator.getMatch(), ...matches],
    simulator: demoSimulator.getStatus(),
  });
});

app.get('/api/matches/demo', (_req: Request, res: Response) => {
  res.json({
    match: demoSimulator.getMatch(),
    latestSeq: demoSimulator.getLatestSeq(),
    simulator: demoSimulator.getStatus(),
  });
});

app.get('/api/matches/:id', (req: Request, res: Response) => {
  const match = findMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  if (match.id === 'demo') {
    res.json({
      match,
      latestSeq: demoSimulator.getLatestSeq(),
      simulator: demoSimulator.getStatus(),
    });
    return;
  }
  res.json({ match });
});

// Ordered ball-by-ball catch-up endpoint (ascending seq for missed-ball replay)
app.get('/api/matches/:id/balls', (req: Request, res: Response) => {
  const match = findMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const afterSeq = Number(req.query.afterSeq ?? 0);
  const limit = Number(req.query.limit ?? 100);

  if (match.id === 'demo') {
    const balls = demoSimulator.getBallsAfter(Number.isFinite(afterSeq) ? afterSeq : 0, limit);
    res.json({
      matchId: 'demo',
      afterSeq: Number.isFinite(afterSeq) ? Math.max(0, Math.floor(afterSeq)) : 0,
      latestSeq: demoSimulator.getLatestSeq(),
      balls,
    });
    return;
  }

  // Fallback for static sample matches: assign stable 1-based ascending seq
  const asc = match.commentary
    .slice()
    .reverse()
    .map((b, idx) => ({ ...b, seq: b.seq ?? idx + 1 }));
  const filtered = asc.filter((b) => b.seq > (Number.isFinite(afterSeq) ? afterSeq : 0));
  res.json({
    matchId: match.id,
    afterSeq: Number.isFinite(afterSeq) ? Math.max(0, Math.floor(afterSeq)) : 0,
    latestSeq: asc.length > 0 ? asc[asc.length - 1].seq : 0,
    balls: filtered.slice(0, Math.max(1, Math.min(200, Number.isFinite(limit) ? limit : 100))),
  });
});

// Sequential replay range endpoint with full per-ball scoreboard snapshots
app.get('/api/matches/:id/replay', (req: Request, res: Response) => {
  const match = findMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  if (match.id === 'demo') {
    const fromSeq = req.query.fromSeq !== undefined ? Number(req.query.fromSeq) : 1;
    const toSeq = req.query.toSeq !== undefined ? Number(req.query.toSeq) : demoSimulator.getLatestSeq();
    const frames = demoSimulator.getReplaySlice(fromSeq, toSeq);
    res.json({
      matchId: 'demo',
      fromSeq,
      toSeq,
      latestSeq: demoSimulator.getLatestSeq(),
      count: frames.length,
      frames,
    });
    return;
  }

  const asc = match.commentary.slice().reverse().map((b, idx) => ({
    ...b,
    seq: b.seq ?? idx + 1,
    isLegal: b.eventType !== 'wide' && b.eventType !== 'noball',
    runsAfter: Number(b.scoreAfter.split('/')[0]) || 0,
    wicketsAfter: Number(b.scoreAfter.split('/')[1]) || 0,
    ballsAfter: b.over * 6 + b.ballInOver,
    oversAfter: b.overLabel,
    crrAfter: 0,
    rrrAfter: null,
    statusNoteAfter: match.statusNote,
    strikerAfter: b.batter,
    nonStrikerAfter: '',
    bowlerFiguresAfter: '',
  }));
  res.json({
    matchId: match.id,
    fromSeq: 1,
    toSeq: asc.length,
    latestSeq: asc.length,
    count: asc.length,
    frames: asc,
  });
});

// Real-time Server-Sent Events stream (pushes every delivery every 3s + missed-ball catch-up)
app.get('/api/matches/:id/stream', (req: Request, res: Response) => {
  if (req.params.id !== 'demo') {
    res.status(404).json({ error: 'Live streaming is available for the demo match.' });
    return;
  }
  const headerLastId = req.headers['last-event-id'];
  const rawAfter =
    typeof req.query.afterSeq === 'string'
      ? Number(req.query.afterSeq)
      : typeof headerLastId === 'string'
        ? Number(headerLastId)
        : undefined;
  const detach = demoSimulator.addSseClient(
    res,
    rawAfter !== undefined && Number.isFinite(rawAfter) ? rawAfter : undefined,
  );
  req.on('close', detach);
});

// Record a delivery directly onto the demo match with consistent stat recalculation
app.post('/api/matches/:id/balls', (req: Request, res: Response) => {
  if (req.params.id !== 'demo') {
    res.status(400).json({ error: 'Direct ball recording endpoint currently supports match ID "demo".' });
    return;
  }
  const body = req.body ?? {};
  const allowedTypes = ['dot', 'run', 'four', 'six', 'wicket', 'wide', 'noball'] as const;
  let frame;
  if (body.eventType && allowedTypes.includes(body.eventType)) {
    const batterRuns = Number(body.batterRuns ?? (body.eventType === 'four' ? 4 : body.eventType === 'six' ? 6 : body.eventType === 'run' ? 1 : 0));
    const extraRuns = Number(body.extraRuns ?? (body.eventType === 'wide' || body.eventType === 'noball' ? 1 : 0));
    if (
      !Number.isFinite(batterRuns) ||
      batterRuns < 0 ||
      batterRuns > 6 ||
      !Number.isFinite(extraRuns) ||
      extraRuns < 0 ||
      extraRuns > 5
    ) {
      res.status(400).json({ error: 'Invalid batterRuns or extraRuns values.' });
      return;
    }
    const labelMap: Record<string, string> = {
      dot: '0',
      run: String(batterRuns),
      four: '4',
      six: '6',
      wicket: 'W',
      wide: extraRuns > 1 ? `${extraRuns}Wd` : 'Wd',
      noball: batterRuns > 0 ? `Nb+${batterRuns}` : 'Nb',
    };
    frame = demoSimulator.step({
      eventType: body.eventType,
      batterRuns,
      extraRuns,
      badgeLabel: typeof body.badgeLabel === 'string' && body.badgeLabel.length <= 8 ? body.badgeLabel : labelMap[body.eventType],
      headline: typeof body.headline === 'string' && body.headline.trim().length > 0 ? body.headline.trim().slice(0, 140) : `Delivery #${demoSimulator.getLatestSeq() + 1}: ${labelMap[body.eventType]}`,
      description: typeof body.description === 'string' && body.description.trim().length > 0 ? body.description.trim().slice(0, 400) : 'Recorded via live scoring API with recalculated scoreboard totals.',
    });
  } else {
    frame = demoSimulator.step();
  }

  if (!frame) {
    res.status(409).json({ error: 'Demo match is already completed. Reset the simulator to continue.' });
    return;
  }

  res.status(201).json({
    ball: frame,
    match: demoSimulator.getMatch(),
    simulator: demoSimulator.getStatus(),
  });
});

// --- Demo Ball Simulator Control Endpoints ---
app.get('/api/socket/status', (_req: Request, res: Response) => {
  res.json({
    transport: 'socket.io',
    path: '/socket.io',
    matchId: 'demo',
    connectedFans: getRoomConnectedCount('demo'),
    latestSeq: demoSimulator.getLatestSeq(),
  });
});

app.get('/api/simulator/status', (_req: Request, res: Response) => {
  res.json({
    status: {
      ...demoSimulator.getStatus(),
      connectedClients: getRoomConnectedCount('demo'),
    },
  });
});

app.post('/api/simulator/start', (req: Request, res: Response) => {
  const intervalMs = typeof req.body?.intervalMs === 'number' ? req.body.intervalMs : undefined;
  const status = demoSimulator.start(intervalMs);
  res.json({ status, match: demoSimulator.getMatch() });
});

app.post('/api/simulator/pause', (_req: Request, res: Response) => {
  const status = demoSimulator.pause();
  res.json({ status, match: demoSimulator.getMatch() });
});

app.post('/api/simulator/step', (_req: Request, res: Response) => {
  const ball = demoSimulator.step();
  if (!ball) {
    res.status(409).json({ error: 'Demo match is completed. Reset to start again.' });
    return;
  }
  res.json({ ball, match: demoSimulator.getMatch(), status: demoSimulator.getStatus() });
});

app.post('/api/simulator/reset', (req: Request, res: Response) => {
  const warmupBalls = typeof req.body?.warmupBalls === 'number' ? req.body.warmupBalls : 0;
  const autoStart = typeof req.body?.autoStart === 'boolean' ? req.body.autoStart : true;
  const result = demoSimulator.reset(warmupBalls, autoStart);
  res.json(result);
});

// Simulate next live delivery and settle pending predictions
app.post('/api/matches/:id/simulate-ball', (req: Request, res: Response) => {
  if (req.params.id === 'demo') {
    const ball = demoSimulator.step();
    res.json({
      match: demoSimulator.getMatch(),
      event: ball,
      resolvedPredictions: [],
      updatedUser: getUserByToken(req.headers.authorization),
      simulator: demoSimulator.getStatus(),
    });
    return;
  }
  const match = findMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  if (match.status !== 'live' || match.innings.length === 0) {
    res.status(400).json({ error: 'Only live matches can advance ball-by-ball.' });
    return;
  }

  const inn = match.innings[match.innings.length - 1];
  const totalBallsLimit = match.totalOvers * 6;
  if (inn.balls >= totalBallsLimit || inn.wickets >= 10) {
    match.status = 'completed';
    res.json({ match, resolvedPredictions: [], event: null });
    return;
  }

  const idx = (simCounters.get(match.id) ?? 0) % BALL_SIMULATION_DECK.length;
  simCounters.set(match.id, idx + 1);
  const template = BALL_SIMULATION_DECK[idx];

  const completedOversBefore = Math.floor(inn.balls / 6);
  const ballInOverAfter = (inn.balls % 6) + 1;
  const overLabel = `${completedOversBefore}.${ballInOverAfter}`;

  const striker = inn.batting.find((b) => b.isNotOut && b.isOnStrike) ?? inn.batting.find((b) => b.isNotOut);
  const nonStriker = inn.batting.find((b) => b.isNotOut && b !== striker);
  const currentBowler = inn.bowling.find((bw) => bw.isCurrent) ?? inn.bowling[inn.bowling.length - 1];

  inn.balls += 1;
  inn.runs += template.runsScored;
  if (template.eventType === 'wicket') {
    inn.wickets += 1;
  }

  if (striker) {
    striker.balls += 1;
    striker.runs += template.runsScored;
    if (template.eventType === 'four') striker.fours += 1;
    if (template.eventType === 'six') striker.sixes += 1;
    if (template.eventType === 'wicket') {
      striker.isNotOut = false;
      striker.isOnStrike = false;
      striker.dismissal = `c deep mid-wicket b ${currentBowler?.name.split(' ')[0] ?? 'bowler'}`;
      inn.fallOfWickets.push({
        wicket: inn.wickets,
        score: inn.runs,
        overs: formatOvers(inn.balls),
        batter: striker.name,
      });
      // Bring in a new batter if available
      const nextIndex = inn.batting.length + 1;
      const newName =
        match.id === 'ind-aus-t20-42' && nextIndex === 6
          ? 'Rinku Singh'
          : match.id === 'mi-csk-ipl-19' && nextIndex === 5
            ? 'Ravindra Jadeja'
            : `Batter ${nextIndex}`;
      inn.batting.push({
        id: `sim_${crypto.randomBytes(3).toString('hex')}`,
        name: newName,
        role: 'Finisher',
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        dismissal: 'batting',
        isNotOut: true,
        isOnStrike: true,
      });
    } else if (template.runsScored % 2 === 1 && nonStriker) {
      striker.isOnStrike = false;
      nonStriker.isOnStrike = true;
    }
  }

  if (currentBowler) {
    currentBowler.balls += 1;
    currentBowler.runs += template.runsScored;
    if (template.eventType === 'wicket') {
      currentBowler.wickets += 1;
    }
  }

  // Update overSummaries
  const targetOverNumber = completedOversBefore + 1;
  let overObj = inn.overSummaries.find((o) => o.overNumber === targetOverNumber);
  if (!overObj) {
    overObj = {
      overNumber: targetOverNumber,
      runs: 0,
      wickets: 0,
      bowler: currentBowler?.name.split(' ')[0] ?? 'Bowler',
      outcomes: [],
    };
    inn.overSummaries.push(overObj);
  }
  overObj.runs += template.runsScored;
  if (template.eventType === 'wicket') overObj.wickets += 1;
  overObj.outcomes.push(template.badgeLabel);

  // Rotate strike at end of over
  const overCompleted = ballInOverAfter === 6;
  if (overCompleted && striker && nonStriker && striker.isNotOut) {
    const tmp = striker.isOnStrike;
    striker.isOnStrike = nonStriker.isOnStrike;
    nonStriker.isOnStrike = tmp;
  }

  // Update current partnership
  const curPs = match.partnerships.find((p) => p.isCurrent);
  if (curPs) {
    if (template.eventType === 'wicket') {
      curPs.isCurrent = false;
      const incoming = inn.batting[inn.batting.length - 1];
      match.partnerships.push({
        wicketLabel: `${inn.wickets + 1}th Wkt (Current)`,
        batterA: incoming?.name.split(' ')[0] ?? 'New Batter',
        batterARuns: 0,
        batterABalls: 0,
        batterB: nonStriker?.name.split(' ')[0] ?? 'Partner',
        batterBRuns: 0,
        batterBBalls: 0,
        totalRuns: 0,
        totalBalls: 0,
        isCurrent: true,
      });
    } else {
      curPs.totalRuns += template.runsScored;
      curPs.totalBalls += 1;
      curPs.batterARuns += template.runsScored;
      curPs.batterABalls += 1;
    }
  }

  const event: BallEvent = {
    id: `ball_${crypto.randomBytes(4).toString('hex')}`,
    over: completedOversBefore,
    ballInOver: ballInOverAfter,
    overLabel,
    batter: striker?.name ?? 'Batter',
    bowler: currentBowler?.name ?? 'Bowler',
    runsScored: template.runsScored,
    eventType: template.eventType,
    badgeLabel: template.badgeLabel,
    headline: template.headline,
    description: template.description,
    timestamp: currentTimeIst(),
    scoreAfter: `${inn.runs}/${inn.wickets}`,
  };
  match.commentary.unshift(event);

  // Check chase / completion status
  if (match.target !== null) {
    const needed = match.target - inn.runs;
    const remBalls = totalBallsLimit - inn.balls;
    if (needed <= 0) {
      match.status = 'completed';
      match.statusNote = `${match.teamB.name} won by ${10 - inn.wickets} wickets`;
    } else if (remBalls <= 0 || inn.wickets >= 10) {
      match.status = 'completed';
      match.statusNote = `${match.teamA.name} won by ${needed - 1} runs`;
    } else {
      const rrr = calculateRequiredRunRate(match.target, inn.runs, remBalls);
      match.statusNote = `${match.teamB.name} need ${needed} runs in ${remBalls} balls (RRR ${rrr})`;
    }
  } else {
    const crr = calculateRunRate(inn.runs, inn.balls);
    match.statusNote = `${match.teamA.name} batting · CRR ${crr}`;
  }

  // Resolve pending predictions for this match
  const resolvedPredictions: PredictionRecord[] = [];
  const timeNow = currentTimeIst();
  for (const pred of predictions) {
    if (pred.matchId !== match.id || pred.status !== 'pending') continue;
    const shouldResolve =
      pred.market === 'next_ball' || (pred.market === 'next_over' && overCompleted);
    if (!shouldResolve) continue;

    const outcome = resolvePredictionOutcome(pred, {
      eventType: event.eventType,
      runsScored: event.runsScored,
      overRuns: overObj.runs,
    });
    pred.status = outcome.won ? 'won' : 'lost';
    pred.awardedPoints = outcome.awardedPoints;
    pred.resolvedAt = timeNow;
    pred.resolutionNote = outcome.note;
    resolvedPredictions.push({ ...pred });

    const storedUser = getStoredUserById(pred.userId);
    if (storedUser) {
      storedUser.predictionsTotal += 1;
      if (outcome.won) {
        storedUser.predictionsWon += 1;
        storedUser.streak += 1;
        storedUser.points += outcome.awardedPoints;
      } else {
        storedUser.streak = 0;
      }
    }
  }

  const reqUser = getUserByToken(req.headers.authorization);
  res.json({
    match,
    event,
    resolvedPredictions,
    updatedUser: reqUser,
  });
});

// --- Fan Chat Routes ---
app.get('/api/matches/:id/chat', (req: Request, res: Response) => {
  const matchId = req.params.id;
  const messages = chatMessages.filter((m) => m.matchId === matchId);
  res.json({ messages });
});

app.post('/api/matches/:id/chat', async (req: Request, res: Response) => {
  const user = getUserByToken(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Please sign in to post in the live fan chat.' });
    return;
  }
  const match = findMatch(req.params.id);
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const rawText = req.body?.text;
  if (typeof rawText !== 'string' || rawText.trim().length < 2 || rawText.trim().length > 280) {
    res.status(400).json({ error: 'Message must be between 2 and 280 characters.' });
    return;
  }
  const senderKey = `${user.id}:${req.ip || 'local'}`;
  const rate = liveStore.checkChatRateLimit(senderKey);
  if (!rate.allowed) {
    res.status(429).json({
      error: rate.error,
      retryAfterSec: rate.retryAfterSec,
      code: 'CHAT_RATE_LIMIT',
    });
    return;
  }
  const trimmedText = rawText.trim();
  const mod = await moderateFanChatMessage(trimmedText);
  if (!mod.allowed) {
    res.status(422).json({
      error: mod.reason || 'Message flagged by moderation.',
      category: mod.category,
      moderationSource: mod.source,
      code: 'MODERATION_BLOCKED',
    });
    return;
  }
  liveStore.recordChatSend(senderKey);
  const message: ChatMessage = {
    id: `msg_${crypto.randomBytes(4).toString('hex')}`,
    matchId: match.id,
    userId: user.id,
    userName: user.name,
    avatarUrl: user.avatarUrl,
    teamSupport: user.favoriteTeam,
    text: trimmedText,
    timestamp: currentTimeIst(),
    likes: 0,
  };
  chatMessages.push(message);
  res.status(201).json({ message, moderation: { allowed: true, source: mod.source } });
});

app.post('/api/chat/:messageId/like', (req: Request, res: Response) => {
  const msg = chatMessages.find((m) => m.id === req.params.messageId);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  msg.likes += 1;
  res.json({ message: msg });
});

// --- Predictions Routes (Points Only - No Money) ---
app.get('/api/predictions/options', (_req: Request, res: Response) => {
  res.json({ options: PREDICTION_OPTIONS });
});

app.get('/api/predictions', (req: Request, res: Response) => {
  const user = getUserByToken(req.headers.authorization);
  const matchId = typeof req.query.matchId === 'string' ? req.query.matchId : null;
  let filtered = predictions.slice().reverse();
  if (matchId) {
    filtered = filtered.filter((p) => p.matchId === matchId);
  }
  if (req.query.mine === '1' && user) {
    filtered = filtered.filter((p) => p.userId === user.id);
  }
  res.json({ predictions: filtered.slice(0, 40) });
});

app.post('/api/predictions', (req: Request, res: Response) => {
  const user = getUserByToken(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Please sign in to place a points prediction.' });
    return;
  }
  const { matchId, market, pickId, stakePoints } = req.body ?? {};
  const match = typeof matchId === 'string' ? findMatch(matchId) : undefined;
  if (!match || match.status !== 'live') {
    res.status(400).json({ error: 'Select a live match to submit a prediction.' });
    return;
  }
  if (market !== 'next_ball' && market !== 'next_over') {
    res.status(400).json({ error: 'Invalid prediction market.' });
    return;
  }
  const optionList = PREDICTION_OPTIONS[market as PredictionMarket];
  const option = optionList.find((o) => o.id === pickId);
  if (!option) {
    res.status(400).json({ error: 'Invalid prediction option selected.' });
    return;
  }
  const stake = Math.floor(Number(stakePoints));
  if (!Number.isFinite(stake) || stake < 25 || stake > 500) {
    res.status(400).json({ error: 'Stake must be between 25 and 500 points.' });
    return;
  }

  const storedUser = getStoredUserById(user.id);
  if (!storedUser || storedUser.points < stake) {
    res.status(400).json({ error: 'Insufficient prediction points balance.' });
    return;
  }

  const inn = match.innings[match.innings.length - 1];
  const overNum = Math.floor((inn?.balls ?? 0) / 6);
  const ballInOver = (inn?.balls ?? 0) % 6;
  const ballNext = ballInOver + 1;
  // For next_over, target the next unstarted over and enforce one pick per user per over
  const targetOverNumber = ballInOver > 0 ? overNum + 2 : overNum + 1;
  const targetRef =
    market === 'next_ball' ? `Over ${overNum}.${ballNext}` : `Over ${targetOverNumber}`;

  if (market === 'next_over') {
    const duplicate = predictions.some(
      (p) =>
        p.userId === user.id &&
        p.matchId === match.id &&
        p.market === 'next_over' &&
        p.targetRef === targetRef,
    );
    if (duplicate) {
      res.status(409).json({
        error: `You already placed a prediction for ${targetRef}. Only one prediction per user per over is allowed.`,
      });
      return;
    }
  }

  storedUser.points -= stake;

  const record: PredictionRecord = {
    id: `pred_${crypto.randomBytes(4).toString('hex')}`,
    userId: user.id,
    userName: user.name,
    matchId: match.id,
    matchLabel: `${match.teamB.code} vs ${match.teamA.code}`,
    market,
    pickId: option.id,
    pickLabel: option.label,
    stakePoints: stake,
    multiplier: option.multiplier,
    potentialPoints: Math.round(stake * option.multiplier),
    awardedPoints: 0,
    targetRef,
    status: 'pending',
    createdAt: currentTimeIst(),
  };

  predictions.push(record);
  res.status(201).json({
    prediction: record,
    user: getUserByToken(req.headers.authorization),
  });
});

// --- Leaderboard Route ---
app.post('/api/simulator/complete-over', (_req: Request, res: Response) => {
  const matchBefore = demoSimulator.getMatch();
  const inn = matchBefore.innings[matchBefore.innings.length - 1];
  if (!inn || matchBefore.status !== 'live') {
    res.status(409).json({ error: 'Demo match is not live.' });
    return;
  }
  const ballsNeeded = 6 - (inn.balls % 6);
  let lastFrame = null;
  // Guard against extras keeping ball count unchanged
  for (let i = 0; i < 18; i += 1) {
    const cur = demoSimulator.getMatch();
    const curInn = cur.innings[cur.innings.length - 1];
    if (!curInn || cur.status !== 'live') break;
    if (i > 0 && curInn.balls % 6 === 0) break;
    lastFrame = demoSimulator.step();
    if (!lastFrame) break;
  }
  res.json({
    ballsRequested: ballsNeeded,
    lastBall: lastFrame,
    match: demoSimulator.getMatch(),
    status: {
      ...demoSimulator.getStatus(),
      connectedClients: getRoomConnectedCount('demo'),
    },
  });
});

// --- Real-Time Live Fan Chat (Rate-Limited + AI Moderated) ---
app.get('/api/live/chat/:matchId', (req: Request, res: Response) => {
  const matchId = req.params.matchId;
  res.json({ messages: liveStore.getChatMessages(matchId) });
});

app.post('/api/live/chat/:matchId', async (req: Request, res: Response) => {
  const matchId = req.params.matchId;
  const { userId, userName, teamSupport, text, avatarUrl } = req.body ?? {};
  if (typeof text !== 'string' || text.trim().length < 2 || text.trim().length > 280) {
    res.status(400).json({ error: 'Message must be between 2 and 280 characters.' });
    return;
  }
  const safeUserId =
    typeof userId === 'string' && userId.trim().length > 0
      ? userId.trim().slice(0, 80)
      : `guest_${req.ip || 'local'}`;
  const senderKey = `${safeUserId}:${req.ip || 'local'}`;

  const rate = liveStore.checkChatRateLimit(senderKey);
  if (!rate.allowed) {
    res.status(429).json({
      error: rate.error,
      retryAfterSec: rate.retryAfterSec,
      code: 'CHAT_RATE_LIMIT',
    });
    return;
  }

  const trimmedText = text.trim();
  const mod = await moderateFanChatMessage(trimmedText);
  if (!mod.allowed) {
    res.status(422).json({
      error: mod.reason || 'Message flagged by moderation.',
      category: mod.category,
      moderationSource: mod.source,
      code: 'MODERATION_BLOCKED',
    });
    return;
  }

  liveStore.recordChatSend(senderKey);
  const message = liveStore.addChatMessage({
    matchId,
    userId: safeUserId,
    userName:
      typeof userName === 'string' && userName.trim().length > 0
        ? userName.trim()
        : 'Cricket Fan',
    teamSupport:
      typeof teamSupport === 'string' && teamSupport.trim().length > 0
        ? teamSupport.trim()
        : 'IND',
    text: trimmedText,
    avatarUrl: typeof avatarUrl === 'string' ? avatarUrl : undefined,
  });

  broadcastChatMessage(matchId, message);
  res.status(201).json({
    message,
    moderation: { allowed: true, source: mod.source },
  });
});

app.post('/api/live/chat/:matchId/:messageId/like', (req: Request, res: Response) => {
  const updated = liveStore.likeChatMessage(req.params.matchId, req.params.messageId);
  if (!updated) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  broadcastChatLike(req.params.matchId, updated);
  res.json({ message: updated });
});

app.delete('/api/live/chat/:matchId/:messageId', (req: Request, res: Response) => {
  const authedUser = getUserByToken(req.headers.authorization);
  // Never trust client-supplied isAdmin flags; only accept verified server admin role
  const isVerifiedAdmin = authedUser?.role === 'admin';
  const requesterId = authedUser?.id ?? String(req.body?.userId ?? req.query.userId ?? '');
  const result = liveStore.deleteChatMessage(
    req.params.matchId,
    req.params.messageId,
    requesterId,
    isVerifiedAdmin,
  );
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  broadcastChatDelete(req.params.matchId, req.params.messageId);
  res.json({ ok: true });
});

// --- Real-Time Over-Bucket Predictions (0-5, 6-10, 11+) & Live Leaderboard ---
app.get('/api/live/predictions', (req: Request, res: Response) => {
  const matchId = typeof req.query.matchId === 'string' ? req.query.matchId : undefined;
  const userId = typeof req.query.userId === 'string' ? req.query.userId : undefined;
  res.json({
    predictions: liveStore.getPredictions(matchId, userId),
    participant: userId ? liveStore.getParticipant(userId) : null,
  });
});

app.post('/api/live/predictions', (req: Request, res: Response) => {
  const {
    matchId,
    userId,
    userName,
    favoriteTeam,
    avatarUrl,
    pickId,
    targetOverNumber,
    stakePoints,
  } = req.body ?? {};

  const match = typeof matchId === 'string' ? findMatch(matchId) : demoSimulator.getMatch();
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  if (typeof userId !== 'string' || userId.trim().length === 0) {
    res.status(400).json({ error: 'User identity is required to lock a prediction.' });
    return;
  }
  if (typeof pickId !== 'string') {
    res.status(400).json({ error: 'Select a run bucket: 0-5, 6-10, or 11+.' });
    return;
  }

  const outcome = liveStore.placeOverPrediction({
    match,
    userId: userId.trim().slice(0, 80),
    userName:
      typeof userName === 'string' && userName.trim().length > 0
        ? userName.trim().slice(0, 48)
        : 'Fan',
    favoriteTeam: typeof favoriteTeam === 'string' ? favoriteTeam : 'IND',
    avatarUrl: typeof avatarUrl === 'string' ? avatarUrl : undefined,
    pickId,
    targetOverNumber:
      typeof targetOverNumber === 'number' ? targetOverNumber : undefined,
    stakePoints: typeof stakePoints === 'number' ? stakePoints : 100,
  });

  if (!outcome.ok) {
    res.status(outcome.status).json({ error: outcome.error });
    return;
  }

  broadcastPredictionCreated(match.id, outcome.prediction);
  broadcastLeaderboard(outcome.leaderboard);

  res.status(201).json({
    prediction: outcome.prediction,
    participant: outcome.participant,
    leaderboard: outcome.leaderboard,
  });
});

app.get('/api/live/leaderboard', (_req: Request, res: Response) => {
  res.json({ leaderboard: liveStore.getLeaderboard() });
});

app.get('/api/leaderboard', (_req: Request, res: Response) => {
  res.json({ leaderboard: getMergedLeaderboard() });
});

// --- AI Routes (Gemini Interactions API, server-side only) ---
const aiRateBuckets = new Map<string, number[]>();
const AI_RATE_LIMIT_MAX = 25;
const AI_RATE_LIMIT_WINDOW_MS = 60_000;

function checkAiRateLimit(req: Request, res: Response): boolean {
  const ip = req.ip || req.socket.remoteAddress || 'local';
  const now = Date.now();
  const windowStart = now - AI_RATE_LIMIT_WINDOW_MS;
  const recent = (aiRateBuckets.get(ip) ?? []).filter((ts) => ts > windowStart);
  if (recent.length >= AI_RATE_LIMIT_MAX) {
    res.status(429).json({
      error: 'Too many AI requests right now. Please wait a minute and try again.',
    });
    return false;
  }
  recent.push(now);
  aiRateBuckets.set(ip, recent);
  return true;
}

function sendAiError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof GeminiApiError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  const message = err instanceof Error ? err.message : fallback;
  res.status(502).json({ error: message });
}

app.post('/api/ai/commentary', async (req: Request, res: Response) => {
  if (!checkAiRateLimit(req, res)) return;
  try {
    const { matchId, ballId, seq } = req.body ?? {};
    const match = typeof matchId === 'string' ? findMatch(matchId) : undefined;
    if (!match) {
      res.status(404).json({ error: 'Please select a valid match.' });
      return;
    }
    if (match.commentary.length === 0) {
      res.status(400).json({ error: 'No deliveries recorded for this match yet.' });
      return;
    }
    const targetBall =
      typeof ballId === 'string'
        ? match.commentary.find((b) => b.id === ballId)
        : typeof seq === 'number'
          ? match.commentary.find((b) => b.seq === seq)
          : match.commentary[0];

    if (!targetBall) {
      res.status(404).json({ error: 'Requested delivery was not found for this match.' });
      return;
    }

    const commentary = await generateBallCommentaryAI(match, targetBall);
    res.json({ commentary });
  } catch (err) {
    sendAiError(res, err, 'Unable to generate AI ball commentary right now.');
  }
});

app.post('/api/ai/ask', async (req: Request, res: Response) => {
  if (!checkAiRateLimit(req, res)) return;
  try {
    const { matchId, question, history } = req.body ?? {};
    const match = typeof matchId === 'string' ? findMatch(matchId) : undefined;
    if (!match) {
      res.status(404).json({ error: 'Please select a valid match.' });
      return;
    }
    const check = sanitizeUserQuestion(question);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (h): h is { role: 'user' | 'assistant'; content: string } =>
              Boolean(h) &&
              (h.role === 'user' || h.role === 'assistant') &&
              typeof h.content === 'string',
          )
          .slice(-6)
      : [];

    const answer = await askTheMatchAI(match, check.value, safeHistory);
    res.json({ answer, timestamp: currentTimeIst() });
  } catch (err) {
    sendAiError(res, err, 'Unable to reach AI analyst right now.');
  }
});

app.get('/api/ai/summary/:matchId', (req: Request, res: Response) => {
  const match = findMatch(req.params.matchId);
  if (!match) {
    res.status(404).json({ error: 'Please select a valid match.' });
    return;
  }
  const rawIdx = req.query.inningsIndex;
  const inningsIndex =
    typeof rawIdx === 'string' && rawIdx.trim() !== '' && Number.isInteger(Number(rawIdx))
      ? Number(rawIdx)
      : undefined;
  const summary = getCachedInningsSummary(match, inningsIndex);
  res.json({ summary });
});

app.post('/api/ai/summary', async (req: Request, res: Response) => {
  if (!checkAiRateLimit(req, res)) return;
  try {
    const { matchId, inningsIndex } = req.body ?? {};
    const match = typeof matchId === 'string' ? findMatch(matchId) : undefined;
    if (!match) {
      res.status(404).json({ error: 'Please select a valid match.' });
      return;
    }
    const validIndex =
      typeof inningsIndex === 'number' &&
      Number.isInteger(inningsIndex) &&
      inningsIndex >= 0 &&
      inningsIndex < match.innings.length
        ? inningsIndex
        : undefined;
    const summary = await generateInningsSummaryAI(match, validIndex);
    res.json({ summary });
  } catch (err) {
    sendAiError(res, err, 'Unable to generate innings summary right now.');
  }
});

// --- Frontend Serving (Vite dev middleware vs production dist) ---
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachSocketHub(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Krikbuzz Live server (HTTP + Socket.IO) running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
