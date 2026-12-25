import { useEffect, useState } from 'react';
import {
  FastForward,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  History,
  Radio,
} from 'lucide-react';
import { api } from '../services/api';
import { getBallBadgeClasses } from '../utils/cricket';
import type { ReplayBallFrame, SimulatorStatus } from '../types/cricket';

interface DemoReplayBarProps {
  simulatorStatus: SimulatorStatus | null;
  lastSeenSeq: number;
  missedCount: number;
  socketConnected?: boolean;
  connectedFans?: number;
  onPauseToggle: () => void;
  onStepBall: () => void;
  onReset: () => void;
  onCatchUp: (latestSeq: number) => void;
  onReplayFrameChange?: (frame: ReplayBallFrame | null) => void;
  busy?: boolean;
}

const SPEED_OPTIONS = [
  { label: '1x', ms: 1200 },
  { label: '2x', ms: 600 },
  { label: '4x', ms: 300 },
];

export function DemoReplayBar({
  simulatorStatus,
  lastSeenSeq,
  missedCount,
  socketConnected = true,
  connectedFans = 0,
  onPauseToggle,
  onStepBall,
  onReset,
  onCatchUp,
  onReplayFrameChange,
  busy = false,
}: DemoReplayBarProps) {
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayFrames, setReplayFrames] = useState<ReplayBallFrame[]>([]);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(600);
  const [loadingReplay, setLoadingReplay] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [replayTitle, setReplayTitle] = useState('Match Replay');

  const currentFrame = replayOpen ? replayFrames[replayIndex] ?? null : null;

  useEffect(() => {
    onReplayFrameChange?.(currentFrame);
  }, [currentFrame, onReplayFrameChange]);

  // Step through replay sequence automatically while playing
  useEffect(() => {
    if (!replayOpen || !replayPlaying || replayFrames.length === 0) return;
    if (replayIndex >= replayFrames.length - 1) {
      setReplayPlaying(false);
      return;
    }
    const id = window.setTimeout(() => {
      setReplayIndex((idx) => Math.min(idx + 1, replayFrames.length - 1));
    }, speedMs);
    return () => window.clearTimeout(id);
  }, [replayOpen, replayPlaying, replayIndex, replayFrames.length, speedMs]);

  const openReplayRange = async (fromSeq: number, title: string) => {
    setLoadingReplay(true);
    setReplayError(null);
    setReplayTitle(title);
    setReplayOpen(true);
    setReplayPlaying(false);
    try {
      const res = await api.getReplay('demo', fromSeq, simulatorStatus?.latestSeq);
      if (res.frames.length === 0) {
        setReplayFrames([]);
        setReplayIndex(0);
        setReplayError('No deliveries recorded in this sequence range yet.');
        return;
      }
      setReplayFrames(res.frames);
      setReplayIndex(0);
      setReplayPlaying(true);
    } catch (err) {
      setReplayError(err instanceof Error ? err.message : 'Unable to load replay sequence.');
    } finally {
      setLoadingReplay(false);
    }
  };

  const closeReplay = () => {
    setReplayOpen(false);
    setReplayPlaying(false);
    setReplayFrames([]);
    onReplayFrameChange?.(null);
    if (simulatorStatus) {
      onCatchUp(simulatorStatus.latestSeq);
    }
  };

  const latestSeq = simulatorStatus?.latestSeq ?? 0;
  const isRunning = Boolean(simulatorStatus?.running);
  const isCompleted = Boolean(simulatorStatus?.completed);

  return (
    <div className="rounded-xl border border-[#223654] bg-[#0B1526] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
            <Radio
              className={`w-3.5 h-3.5 ${isRunning ? 'text-emerald-400 animate-pulse' : isCompleted ? 'text-sky-400' : 'text-amber-400'}`}
              aria-hidden="true"
            />
            {isCompleted
              ? 'Demo Match Completed'
              : isRunning
                ? `Auto-scoring · every ${((simulatorStatus?.intervalMs ?? 3000) / 1000).toFixed(0)}s`
                : 'Simulator Paused'}
          </span>
          <span className="font-mono text-slate-400 tabular-nums">
            Match ID: <span className="text-slate-200">demo</span> · Seq{' '}
            <span className="text-emerald-400 font-semibold">#{latestSeq}</span>
          </span>
          <span className="text-slate-400 tabular-nums">
            {socketConnected
              ? `${Math.max(1, connectedFans)} ${Math.max(1, connectedFans) === 1 ? 'fan' : 'fans'} watching`
              : 'Reconnecting…'}
          </span>
          {missedCount > 0 && !replayOpen && (
            <span className="font-mono text-amber-300 tabular-nums">
              {missedCount} missed {missedCount === 1 ? 'ball' : 'balls'} since #{lastSeenSeq}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {missedCount > 0 && !replayOpen && (
            <button
              type="button"
              onClick={() =>
                void openReplayRange(lastSeenSeq + 1, `Missed Balls Replay (#${lastSeenSeq + 1}–#${latestSeq})`)
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer whitespace-nowrap"
            >
              <FastForward className="w-3.5 h-3.5" />
              Replay {missedCount} Missed
            </button>
          )}

          <button
            type="button"
            disabled={latestSeq === 0}
            onClick={() =>
              void openReplayRange(1, `Full Match Replay (#1–#${latestSeq})`)
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A4266] bg-[#15253D] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-[#1B2F4D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <History className="w-3.5 h-3.5 text-sky-400" />
            Replay Sequence
          </button>

          <button
            type="button"
            disabled={busy || isCompleted}
            onClick={onPauseToggle}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A4266] bg-[#15253D] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-[#1B2F4D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {isRunning ? <Pause className="w-3.5 h-3.5 text-amber-300" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
            {isRunning ? 'Pause' : 'Resume'}
          </button>

          <button
            type="button"
            disabled={busy || isCompleted}
            onClick={onStepBall}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <SkipForward className="w-3.5 h-3.5" />
            Next Ball
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onReset}
            title="Reset demo match back to 0/0 (0.0 ov)"
            className="inline-flex items-center gap-1 rounded-lg border border-[#223654] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Sequential Missed-Ball Replay Player */}
      {replayOpen && (
        <div className="border-t border-[#223654] pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-sky-300">{replayTitle}</div>
            <div className="flex items-center gap-2">
              {SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setSpeedMs(opt.ms)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                    speedMs === opt.ms
                      ? 'bg-sky-600 text-white'
                      : 'bg-[#15253D] text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                onClick={closeReplay}
                className="text-xs font-medium text-emerald-400 hover:text-emerald-300 ml-2 cursor-pointer"
              >
                Catch Up to Live
              </button>
            </div>
          </div>

          {loadingReplay ? (
            <p className="text-xs text-slate-400 py-2">Loading ordered ball sequence…</p>
          ) : replayError ? (
            <p className="text-xs text-red-400 py-2">{replayError}</p>
          ) : currentFrame ? (
            <>
              <div className="rounded-lg border border-sky-500/35 bg-[#0F1C30] p-4 flex flex-wrap items-start gap-4">
                <div className="flex flex-col items-center gap-1 shrink-0 w-14">
                  <span className="font-mono text-xs text-slate-300 tabular-nums">
                    {currentFrame.overLabel}
                  </span>
                  <span
                    className={`inline-flex h-8 min-w-8 px-1.5 items-center justify-center rounded-md font-mono text-xs font-semibold ${getBallBadgeClasses(
                      currentFrame.eventType,
                    )}`}
                  >
                    {currentFrame.badgeLabel}
                  </span>
                  <span className="font-mono text-[10px] text-sky-300 tabular-nums">
                    #{currentFrame.seq}
                  </span>
                </div>

                <div className="flex-1 min-w-[200px] space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-white">
                      {currentFrame.headline}
                    </div>
                    <div className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                      {currentFrame.scoreAfter} ({currentFrame.oversAfter} ov) · CRR{' '}
                      {currentFrame.crrAfter.toFixed(2)}
                      {currentFrame.rrrAfter !== null
                        ? ` · RRR ${currentFrame.rrrAfter.toFixed(2)}`
                        : ''}
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {currentFrame.description}
                  </p>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    {currentFrame.bowler} ({currentFrame.bowlerFiguresAfter}) to {currentFrame.batter} · {currentFrame.statusNoteAfter}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label="Previous ball in replay"
                  disabled={replayIndex === 0}
                  onClick={() => {
                    setReplayPlaying(false);
                    setReplayIndex((i) => Math.max(0, i - 1));
                  }}
                  className="rounded-md border border-[#223654] bg-[#15253D] p-1.5 text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={replayPlaying ? 'Pause replay' : 'Play replay'}
                  onClick={() => {
                    if (replayIndex >= replayFrames.length - 1) {
                      setReplayIndex(0);
                    }
                    setReplayPlaying((p) => !p);
                  }}
                  className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {replayPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  aria-label="Next ball in replay"
                  disabled={replayIndex >= replayFrames.length - 1}
                  onClick={() => {
                    setReplayPlaying(false);
                    setReplayIndex((i) => Math.min(replayFrames.length - 1, i + 1));
                  }}
                  className="rounded-md border border-[#223654] bg-[#15253D] p-1.5 text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  aria-label="Replay sequence position"
                  min={0}
                  max={Math.max(0, replayFrames.length - 1)}
                  value={replayIndex}
                  onChange={(e) => {
                    setReplayPlaying(false);
                    setReplayIndex(Number(e.target.value));
                  }}
                  className="flex-1 accent-sky-500 cursor-pointer"
                />
                <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0">
                  {replayIndex + 1} / {replayFrames.length} (Seq #{currentFrame.seq})
                </span>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
