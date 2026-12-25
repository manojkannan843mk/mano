import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { demoSimulator } from './demoSimulator';
import { generateInningsSummaryAI } from './gemini';
import { liveStore } from './liveStore';
import { detectLatestCompletedInnings } from '../src/utils/aiContext';
import type {
  ChatMessage,
  CricketMatch,
  LeaderboardEntry,
  ReplayBallFrame,
  SimulatorStatus,
} from '../src/types/cricket';

export interface SocketBallPayload {
  matchId: string;
  seq: number;
  emittedAtMs: number;
  ball: ReplayBallFrame;
  match: CricketMatch;
  status: SimulatorStatus;
}

export interface SocketReplayPayload {
  matchId: string;
  afterSeq: number;
  latestSeq: number;
  balls: ReplayBallFrame[];
}

export interface SocketPresencePayload {
  matchId: string;
  connectedFans: number;
}

let ioInstance: SocketIOServer | null = null;

function roomName(matchId: string): string {
  return `match:${matchId}`;
}

function chatRoomName(matchId: string): string {
  return `chat:${matchId}`;
}

export function getRoomConnectedCount(matchId: string): number {
  if (!ioInstance) return 0;
  return ioInstance.sockets.adapter.rooms.get(roomName(matchId))?.size ?? 0;
}

function broadcastPresence(matchId: string): void {
  if (!ioInstance) return;
  const payload: SocketPresencePayload = {
    matchId,
    connectedFans: getRoomConnectedCount(matchId),
  };
  ioInstance.to(roomName(matchId)).emit('match:presence', payload);
}

export function broadcastChatMessage(matchId: string, message: ChatMessage): void {
  ioInstance?.to(roomName(matchId)).to(chatRoomName(matchId)).emit('chat:message', { matchId, message });
}

export function broadcastChatLike(matchId: string, message: ChatMessage): void {
  ioInstance?.to(roomName(matchId)).to(chatRoomName(matchId)).emit('chat:liked', { matchId, message });
}

export function broadcastChatDelete(matchId: string, messageId: string): void {
  ioInstance?.to(roomName(matchId)).to(chatRoomName(matchId)).emit('chat:deleted', { matchId, messageId });
}

export function broadcastLeaderboard(leaderboard: LeaderboardEntry[]): void {
  ioInstance?.emit('leaderboard:updated', { leaderboard });
}

export function broadcastPredictionCreated(matchId: string, prediction: unknown): void {
  ioInstance?.to(roomName(matchId)).emit('prediction:created', { matchId, prediction });
}

export function attachSocketHub(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: true,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  ioInstance = io;

  const autoSummarizedKeys = new Set<string>();
  let lastObservedBalls =
    demoSimulator.getMatch().innings[demoSimulator.getMatch().innings.length - 1]?.balls ?? 0;

  // Forward every simulator event immediately to all connected clients in match:demo
  demoSimulator.subscribeEvents((eventName, payload) => {
    const room = roomName('demo');
    if (eventName === 'ball') {
      const data = payload as {
        ball: ReplayBallFrame;
        match: CricketMatch;
        status: SimulatorStatus;
      };
      const ballMsg: SocketBallPayload = {
        matchId: 'demo',
        seq: data.ball.seq,
        emittedAtMs: Date.now(),
        ball: data.ball,
        match: data.match,
        status: {
          ...data.status,
          connectedClients: getRoomConnectedCount('demo'),
        },
      };
      io.to(room).emit('match:ball', ballMsg);

      // Auto-settle completed over bucket predictions (0-5, 6-10, 11+) & update leaderboard
      const activeInn =
        data.match.innings.length > 0
          ? data.match.innings[data.match.innings.length - 1]
          : null;
      if (activeInn && activeInn.balls > lastObservedBalls) {
        if (activeInn.balls % 6 === 0) {
          const completedOverNum = activeInn.balls / 6;
          const overSummary = activeInn.overSummaries.find(
            (o) => o.overNumber === completedOverNum,
          );
          if (overSummary) {
            const { settled, leaderboard } = liveStore.settleCompletedOver(
              data.match,
              completedOverNum,
              overSummary.runs,
            );
            if (settled.length > 0) {
              io.to(room).emit('prediction:settled', {
                matchId: 'demo',
                overNumber: completedOverNum,
                runsInOver: overSummary.runs,
                settled,
                leaderboard,
              });
              io.emit('leaderboard:updated', { leaderboard });
            }
          }
        }
        lastObservedBalls = activeInn.balls;
      }

      // When a full innings completes (e.g., match ends), notify fans & auto-generate AI summary once
      const completed = detectLatestCompletedInnings(data.match);
      if (
        completed &&
        completed.inningsIndex === data.match.innings.length - 1 &&
        !autoSummarizedKeys.has(completed.key)
      ) {
        autoSummarizedKeys.add(completed.key);
        io.to(room).emit('match:innings_ended', {
          matchId: 'demo',
          inningsIndex: completed.inningsIndex,
          inningsLabel: completed.label,
          scoreLine: completed.scoreLine,
        });
        if (process.env.GEMINI_API_KEY) {
          void generateInningsSummaryAI(data.match, completed.inningsIndex)
            .then((summary) => {
              io.to(room).emit('match:ai_summary', {
                matchId: 'demo',
                summary,
              });
            })
            .catch((err) => {
              console.warn(
                'Auto innings summary skipped:',
                err instanceof Error ? err.message : String(err),
              );
            });
        }
      }
    } else if (eventName === 'status') {
      const status = payload as SimulatorStatus;
      io.to(room).emit('match:status', {
        ...status,
        connectedClients: getRoomConnectedCount('demo'),
      });
    } else if (eventName === 'reset') {
      const data = payload as { match: CricketMatch; status: SimulatorStatus };
      autoSummarizedKeys.clear();
      liveStore.resetDemoPredictions();
      const resetInn =
        data.match.innings.length > 0
          ? data.match.innings[data.match.innings.length - 1]
          : null;
      lastObservedBalls = resetInn?.balls ?? 0;
      io.to(room).emit('match:reset', {
        matchId: 'demo',
        match: data.match,
        status: {
          ...data.status,
          connectedClients: getRoomConnectedCount('demo'),
        },
      });
      io.emit('leaderboard:updated', { leaderboard: liveStore.getLeaderboard() });
    }
  });

  io.on('connection', (socket: Socket) => {
    const joinedMatches = new Set<string>();

    socket.on(
      'match:join',
      (payload?: { matchId?: string; lastSeenSeq?: number }) => {
        const matchId =
          typeof payload?.matchId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(payload.matchId)
            ? payload.matchId
            : 'demo';
        const room = roomName(matchId);
        socket.join(room);
        joinedMatches.add(matchId);

        if (matchId === 'demo') {
          const latestSeq = demoSimulator.getLatestSeq();
          const status = {
            ...demoSimulator.getStatus(),
            connectedClients: getRoomConnectedCount(matchId),
          };

          // 1. Send authoritative current snapshot
          socket.emit('match:snapshot', {
            matchId,
            latestSeq,
            match: demoSimulator.getMatch(),
            status,
            connectedFans: status.connectedClients,
          });

          // 2. If reconnecting fan missed deliveries, replay ALL missed balls in strict ascending order
          const rawLast = payload?.lastSeenSeq;
          if (
            typeof rawLast === 'number' &&
            Number.isFinite(rawLast) &&
            rawLast >= 0 &&
            rawLast < latestSeq
          ) {
            const afterSeq = Math.floor(rawLast);
            const missed = demoSimulator.getBallsAfter(afterSeq, 300);
            const replayPayload: SocketReplayPayload = {
              matchId,
              afterSeq,
              latestSeq,
              balls: missed,
            };
            socket.emit('match:replay', replayPayload);
          }

          // 3. Push current real-time leaderboard snapshot
          socket.emit('leaderboard:updated', {
            leaderboard: liveStore.getLeaderboard(),
          });
        }

        // 4. Notify all fans in the room of updated live presence count
        broadcastPresence(matchId);
      },
    );

    socket.on(
      'match:request_replay',
      (payload?: { matchId?: string; afterSeq?: number }) => {
        const matchId = payload?.matchId === 'demo' ? 'demo' : null;
        if (!matchId) return;
        const afterSeq =
          typeof payload?.afterSeq === 'number' && Number.isFinite(payload.afterSeq)
            ? Math.max(0, Math.floor(payload.afterSeq))
            : 0;
        const replayPayload: SocketReplayPayload = {
          matchId,
          afterSeq,
          latestSeq: demoSimulator.getLatestSeq(),
          balls: demoSimulator.getBallsAfter(afterSeq, 300),
        };
        socket.emit('match:replay', replayPayload);
      },
    );

    socket.on('match:leave', (payload?: { matchId?: string }) => {
      if (typeof payload?.matchId !== 'string') return;
      const room = roomName(payload.matchId);
      socket.leave(room);
      joinedMatches.delete(payload.matchId);
      broadcastPresence(payload.matchId);
    });

    socket.on('chat:join', (payload?: { matchId?: string }) => {
      const matchId =
        typeof payload?.matchId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(payload.matchId)
          ? payload.matchId
          : 'demo';
      socket.join(chatRoomName(matchId));
    });

    socket.on('chat:leave', (payload?: { matchId?: string }) => {
      if (typeof payload?.matchId !== 'string') return;
      socket.leave(chatRoomName(payload.matchId));
    });

    socket.on('disconnect', () => {
      for (const mId of joinedMatches) {
        broadcastPresence(mId);
      }
      joinedMatches.clear();
    });
  });

  return io;
}
