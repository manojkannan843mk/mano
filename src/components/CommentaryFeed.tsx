import { useState } from 'react';
import { Sparkles, AlertCircle, RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import type { AiBallCommentary, BallEvent, CommentaryFilter } from '../types/cricket';
import { filterCommentary, getBallBadgeClasses } from '../utils/cricket';

interface CommentaryFeedProps {
  events: BallEvent[];
  matchId?: string;
  maxItems?: number;
  showFilters?: boolean;
  highlightSeq?: number | null;
}

const FILTERS: Array<{ id: CommentaryFilter; label: string }> = [
  { id: 'all', label: 'All Balls' },
  { id: 'boundaries', label: 'Boundaries' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'dots', label: 'Dots' },
];

export function CommentaryFeed({
  events,
  matchId,
  maxItems,
  showFilters = true,
  highlightSeq = null,
}: CommentaryFeedProps) {
  const [filter, setFilter] = useState<CommentaryFilter>('all');
  const [aiCalls, setAiCalls] = useState<Record<string, AiBallCommentary>>({});
  const [loadingBallId, setLoadingBallId] = useState<string | null>(null);
  const [aiErrors, setAiErrors] = useState<Record<string, string>>({});

  const filtered = filterCommentary(events, filter);
  const displayed = maxItems ? filtered.slice(0, maxItems) : filtered;
  const latestBall = displayed[0] ?? events[0] ?? null;

  const generateAiCall = async (ball: BallEvent) => {
    if (!matchId || loadingBallId === ball.id) return;
    setLoadingBallId(ball.id);
    setAiErrors((prev) => {
      const next = { ...prev };
      delete next[ball.id];
      return next;
    });
    try {
      const res = await api.generateBallCommentaryAI(matchId, ball.id, ball.seq);
      setAiCalls((prev) => ({ ...prev, [ball.id]: res.commentary }));
    } catch (err) {
      setAiErrors((prev) => ({
        ...prev,
        [ball.id]:
          err instanceof Error
            ? err.message
            : 'Unable to generate AI commentary for this delivery.',
      }));
    } finally {
      setLoadingBallId(null);
    }
  };

  return (
    <div className="space-y-4">
      {(showFilters || (matchId && latestBall)) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showFilters ? (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter commentary">
              {FILTERS.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-sky-600 text-white'
                        : 'bg-[#15253D] text-slate-300 hover:bg-[#1B2F4D] hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div />
          )}

          {matchId && latestBall && (
            <button
              type="button"
              disabled={loadingBallId !== null}
              onClick={() => void generateAiCall(latestBall)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-600/15 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-600/25 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loadingBallId === latestBall.id ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {loadingBallId === latestBall.id
                ? 'Generating…'
                : `AI Call (${latestBall.overLabel})`}
            </button>
          )}
        </div>
      )}

      {displayed.length === 0 ? (
        <div className="rounded-xl border border-[#223654] bg-[#0F1C30]/60 p-8 text-center text-sm text-slate-400">
          {events.length === 0
            ? 'Ball-by-ball commentary will stream here once the match begins.'
            : 'No deliveries match this filter yet.'}
        </div>
      ) : (
        <div className="divide-y divide-[#223654]/80 border-t border-b border-[#223654]/80">
          {displayed.map((ball) => {
            const isHighlighted = highlightSeq !== null && ball.seq === highlightSeq;
            const aiCall = aiCalls[ball.id];
            const aiErr = aiErrors[ball.id];
            const isLoading = loadingBallId === ball.id;

            return (
              <article
                key={ball.id}
                className={`flex items-start gap-4 py-4 px-2 -mx-2 rounded-lg transition-colors ${
                  isHighlighted ? 'bg-emerald-600/15 ring-1 ring-emerald-500/40' : ''
                }`}
              >
                <div className="flex flex-col items-center gap-1 shrink-0 w-14">
                  <span className="font-mono text-xs font-semibold text-slate-200 tabular-nums">
                    {ball.overLabel}
                  </span>
                  <span
                    className={`inline-flex h-8 min-w-8 px-1.5 items-center justify-center rounded-md font-mono text-xs font-semibold tabular-nums ${getBallBadgeClasses(
                      ball.eventType,
                    )}`}
                  >
                    {ball.badgeLabel}
                  </span>
                  {typeof ball.seq === 'number' && (
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      #{ball.seq}
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-100 leading-snug">
                      {ball.headline}
                    </h4>
                    <span className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                      {ball.scoreAfter}
                      {ball.oversAfter ? ` (${ball.oversAfter})` : ''} · {ball.timestamp}
                    </span>
                  </div>
                  <p className="text-sm text-slate-300 leading-relaxed">{ball.description}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400 tabular-nums">
                      <span>
                        {ball.bowler} to {ball.batter}
                      </span>
                      {typeof ball.crrAfter === 'number' && (
                        <span>CRR {ball.crrAfter.toFixed(2)}</span>
                      )}
                      {ball.isLegal === false && (
                        <span className="text-amber-300">Extra delivery</span>
                      )}
                    </div>

                    {matchId && !aiCall && (
                      <button
                        type="button"
                        disabled={loadingBallId !== null}
                        onClick={() => void generateAiCall(ball)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-600/15 hover:text-sky-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isLoading ? (
                          <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-3 h-3" aria-hidden="true" />
                        )}
                        {isLoading ? 'Writing…' : 'AI Commentary'}
                      </button>
                    )}
                  </div>

                  {aiCall && (
                    <div className="mt-2 rounded-lg border border-sky-500/30 bg-[#0B1526] px-3.5 py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1 font-semibold text-sky-300">
                          <Sparkles className="w-3 h-3" aria-hidden="true" />
                          AI Commentary · {aiCall.headline}
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {aiCall.generatedAt}
                        </span>
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {aiCall.commentary}
                      </p>
                    </div>
                  )}

                  {aiErr && (
                    <div
                      role="alert"
                      className="mt-2 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-400 mt-0.5" />
                      <span>{aiErr}</span>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
