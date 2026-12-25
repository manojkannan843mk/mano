import type { Response } from 'express';
import {
  DEMO_SCRIPTED_DELIVERIES,
  applyDeliveryToMatch,
  createInitialDemoMatch,
  formatIstClock,
  getScriptedDelivery,
  type ScriptedDelivery,
} from '../src/utils/scoringEngine';
import type {
  CricketMatch,
  ReplayBallFrame,
  SimulatorStatus,
} from '../src/types/cricket';

const DEFAULT_INTERVAL_MS = 3000;
const INITIAL_WARMUP_BALLS = 12; // Starts at ~1.5 overs (seq 1..12) so replay & charts are rich immediately

export class DemoMatchSimulator {
  private match: CricketMatch;
  private history: ReplayBallFrame[] = [];
  private latestSeq = 0;
  private running = false;
  private intervalMs = DEFAULT_INTERVAL_MS;
  private timer: NodeJS.Timeout | null = null;
  private lastTickMs: number | null = null;
  private lastBallAt: string | null = null;
  private sseClients = new Set<Response>();
  private eventListeners = new Set<(eventName: string, payload: unknown) => void>();

  constructor() {
    this.match = createInitialDemoMatch();
    this.warmup(INITIAL_WARMUP_BALLS);
    this.start(DEFAULT_INTERVAL_MS);
  }

  private warmup(count: number): void {
    const now = Date.now();
    for (let i = 1; i <= count; i += 1) {
      if (this.match.status !== 'live') break;
      const delivery = getScriptedDelivery(i);
      const ts = formatIstClock(new Date(now - (count - i) * this.intervalMs));
      const res = applyDeliveryToMatch(this.match, delivery, i, ts);
      this.match = res.match;
      this.history.push(res.frame);
      this.latestSeq = i;
      this.lastBallAt = ts;
    }
    this.lastTickMs = Date.now();
  }

  public getMatch(): CricketMatch {
    return this.match;
  }

  public getHistory(): ReplayBallFrame[] {
    return this.history;
  }

  public getLatestSeq(): number {
    return this.latestSeq;
  }

  public getBallsAfter(afterSeq: number, limit = 100): ReplayBallFrame[] {
    const start = Math.max(0, Math.floor(afterSeq));
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit) || 100));
    return this.history.filter((b) => b.seq > start).slice(0, safeLimit);
  }

  public getReplaySlice(fromSeq?: number, toSeq?: number): ReplayBallFrame[] {
    const from = Number.isFinite(fromSeq) ? Math.max(1, Math.floor(fromSeq!)) : 1;
    const to = Number.isFinite(toSeq) ? Math.floor(toSeq!) : this.latestSeq;
    if (to < from) return [];
    return this.history.filter((b) => b.seq >= from && b.seq <= to);
  }

  public getStatus(): SimulatorStatus {
    const nextBallInMs =
      this.running && this.lastTickMs !== null && this.match.status === 'live'
        ? Math.max(0, this.intervalMs - (Date.now() - this.lastTickMs))
        : null;

    return {
      matchId: this.match.id,
      running: this.running && this.match.status === 'live',
      intervalMs: this.intervalMs,
      latestSeq: this.latestSeq,
      totalScriptedBalls: DEMO_SCRIPTED_DELIVERIES.length,
      completed: this.match.status === 'completed',
      lastBallAt: this.lastBallAt,
      nextBallInMs,
      connectedClients: this.sseClients.size,
    };
  }

  public step(customDelivery?: ScriptedDelivery): ReplayBallFrame | null {
    if (this.match.status !== 'live') {
      this.pause();
      this.broadcast('status', this.getStatus());
      return null;
    }

    const nextSeq = this.latestSeq + 1;
    const delivery = customDelivery ?? getScriptedDelivery(nextSeq);
    const ts = formatIstClock();
    const res = applyDeliveryToMatch(this.match, delivery, nextSeq, ts);

    this.match = res.match;
    this.history.push(res.frame);
    this.latestSeq = nextSeq;
    this.lastBallAt = ts;
    this.lastTickMs = Date.now();

    if (res.inningsCompleted) {
      this.pause();
    }

    this.broadcast(
      'ball',
      {
        ball: res.frame,
        match: this.match,
        status: this.getStatus(),
      },
      String(res.frame.seq),
    );

    return res.frame;
  }

  public start(intervalMs?: number): SimulatorStatus {
    if (typeof intervalMs === 'number' && Number.isFinite(intervalMs)) {
      // Allow 1s..10s intervals, default 3000ms (guaranteed at least 1 ball every 3s at default)
      this.intervalMs = Math.max(1000, Math.min(10000, Math.floor(intervalMs)));
    }
    if (this.match.status !== 'live') {
      this.running = false;
      this.broadcast('status', this.getStatus());
      return this.getStatus();
    }

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    this.running = true;
    this.lastTickMs = Date.now();
    this.timer = setInterval(() => {
      this.step();
    }, this.intervalMs);

    // Don't block Node process shutdown
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }

    this.broadcast('status', this.getStatus());
    return this.getStatus();
  }

  public pause(): SimulatorStatus {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.broadcast('status', this.getStatus());
    return this.getStatus();
  }

  public reset(warmupBalls = 0, autoStart = true): {
    match: CricketMatch;
    status: SimulatorStatus;
  } {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.match = createInitialDemoMatch();
    this.history = [];
    this.latestSeq = 0;
    this.lastBallAt = null;
    this.lastTickMs = Date.now();

    if (warmupBalls > 0) {
      this.warmup(Math.min(warmupBalls, 24));
    }

    this.broadcast('reset', {
      match: this.match,
      status: this.getStatus(),
    });

    if (autoStart) {
      this.start(this.intervalMs);
    }

    return {
      match: this.match,
      status: this.getStatus(),
    };
  }

  public addSseClient(res: Response, afterSeq?: number): () => void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    this.sseClients.add(res);

    // Send initial authoritative snapshot immediately
    res.write(
      `event: snapshot\ndata: ${JSON.stringify({
        match: this.match,
        status: this.getStatus(),
      })}\n\n`,
    );

    // Automatically push missed balls strictly in sequence order if client provides afterSeq / Last-Event-ID
    if (typeof afterSeq === 'number' && Number.isFinite(afterSeq) && afterSeq >= 0 && afterSeq < this.latestSeq) {
      const missed = this.getBallsAfter(afterSeq, 100);
      for (const b of missed) {
        res.write(
          `id: ${b.seq}\nevent: missed\ndata: ${JSON.stringify({ ball: b })}\n\n`,
        );
      }
    }

    // Keep-alive heartbeat every 15s for proxies
    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        // connection already closed
      }
    }, 15000);
    if (typeof heartbeat.unref === 'function') {
      heartbeat.unref();
    }

    return () => {
      clearInterval(heartbeat);
      this.sseClients.delete(res);
    };
  }

  public subscribeEvents(
    listener: (eventName: string, payload: unknown) => void,
  ): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  private broadcast(eventName: string, payload: unknown, id?: string): void {
    for (const listener of this.eventListeners) {
      try {
        listener(eventName, payload);
      } catch {
        // isolate subscriber errors
      }
    }
    const idLine = id ? `id: ${id}\n` : '';
    const message = `${idLine}event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of this.sseClients) {
      try {
        client.write(message);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }
}

export const demoSimulator = new DemoMatchSimulator();
