import { useState } from 'react';
import { ArrowRight, Play, Sparkles, Trophy, MessageSquare } from 'lucide-react';
import { MatchImage } from './MatchImage';
import { CommentaryFeed } from './CommentaryFeed';
import { WinProbabilityBar } from './ScoreCharts';
import { DemoReplayBar } from './DemoReplayBar';
import type {
  CricketMatch,
  LeaderboardEntry,
  NavSection,
  ReplayBallFrame,
  SimulatorStatus,
  UserProfile,
} from '../types/cricket';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  computeWinProbability,
  formatOvers,
  getBallBadgeClasses,
} from '../utils/cricket';

interface DashboardViewProps {
  matches: CricketMatch[];
  selectedMatch: CricketMatch;
  leaderboard: LeaderboardEntry[];
  user: UserProfile | null;
  isUsingSamplePreview: boolean;
  demoStatus: SimulatorStatus | null;
  demoLastSeenSeq: number;
  demoMissedCount: number;
  demoBusy: boolean;
  socketConnected?: boolean;
  connectedFans?: number;
  onDemoPauseToggle: () => void;
  onDemoStep: () => void;
  onDemoReset: () => void;
  onDemoCatchUp: (latestSeq: number) => void;
  onSelectMatch: (matchId: string) => void;
  onNavigate: (section: NavSection) => void;
  onSimulateBall: (matchId: string) => void;
  simulating: boolean;
}

export function DashboardView({
  matches,
  selectedMatch,
  leaderboard,
  user,
  isUsingSamplePreview,
  demoStatus,
  demoLastSeenSeq,
  demoMissedCount,
  demoBusy,
  socketConnected,
  connectedFans,
  onDemoPauseToggle,
  onDemoStep,
  onDemoReset,
  onDemoCatchUp,
  onSelectMatch,
  onNavigate,
  onSimulateBall,
  simulating,
}: DashboardViewProps) {
  const [replayFrame, setReplayFrame] = useState<ReplayBallFrame | null>(null);
  const isAdmin = user?.role === 'admin' && Boolean(user.emailVerified);
  const isDemo = selectedMatch.id === 'demo';
  const activeInnings =
    selectedMatch.innings.length > 0
      ? selectedMatch.innings[selectedMatch.innings.length - 1]
      : null;
  const firstInnings = selectedMatch.innings.length > 1 ? selectedMatch.innings[0] : null;
  const battingTeam =
    activeInnings?.teamCode === selectedMatch.teamB.code
      ? selectedMatch.teamB
      : selectedMatch.teamA;
  const bowlingTeam =
    battingTeam.code === selectedMatch.teamA.code
      ? selectedMatch.teamB
      : selectedMatch.teamA;

  const ballsRemaining = activeInnings
    ? Math.max(0, selectedMatch.totalOvers * 6 - activeInnings.balls)
    : selectedMatch.totalOvers * 6;
  const crr = activeInnings
    ? calculateRunRate(activeInnings.runs, activeInnings.balls)
    : 0;
  const rrr =
    activeInnings && selectedMatch.target !== null
      ? calculateRequiredRunRate(selectedMatch.target, activeInnings.runs, ballsRemaining)
      : 0;
  const winProb = activeInnings
    ? computeWinProbability({
        battingRuns: activeInnings.runs,
        target: selectedMatch.target,
        wicketsLost: activeInnings.wickets,
        ballsRemaining,
        totalOvers: selectedMatch.totalOvers,
      })
    : { battingWinPct: 50, bowlingWinPct: 50 };

  const currentOverOutcomes =
    activeInnings && activeInnings.overSummaries.length > 0
      ? activeInnings.overSummaries[activeInnings.overSummaries.length - 1].outcomes
      : [];

  return (
    <div className="space-y-8">
      {/* Hero stadium match spotlight */}
      <section className="relative overflow-hidden rounded-2xl border border-[#223654] bg-[#0F1C30]">
        <div className="grid lg:grid-cols-12 items-stretch">
          {/* Left: Match photo with measured scrim and headline */}
          <div className="relative lg:col-span-7 min-h-[280px] sm:min-h-[340px]">
            <MatchImage
              src={selectedMatch.bannerUrl}
              alt={`${selectedMatch.venue.stadium} during ${selectedMatch.teamB.name} vs ${selectedMatch.teamA.name}`}
              className="absolute inset-0 w-full h-full object-cover"
              fallbackLabel={selectedMatch.venue.stadium}
            />
            <div
              className="absolute inset-0 bg-gradient-to-t from-[#08111F] via-[#08111F]/72 to-[#08111F]/48"
              aria-hidden="true"
            />
            <div className="relative z-10 flex h-full flex-col justify-end p-6 sm:p-8 space-y-4">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-200 tracking-wide">
                {selectedMatch.status === 'live' ? (
                  <span className="text-emerald-400 font-semibold">Live</span>
                ) : selectedMatch.status === 'completed' ? (
                  <span className="text-sky-300 font-semibold">Completed</span>
                ) : (
                  <span className="text-amber-300 font-semibold">Upcoming</span>
                )}
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span>{selectedMatch.series}</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span>{selectedMatch.matchNumber}</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white leading-[1.05] text-balance">
                {selectedMatch.teamB.name} vs {selectedMatch.teamA.name}
              </h1>

              <p className="text-sm text-slate-200 max-w-xl">
                {selectedMatch.statusNote} · {selectedMatch.venue.stadium}, {selectedMatch.venue.city}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('match')}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open Match Centre
                  <ArrowRight className="w-4 h-4" />
                </button>
                {isAdmin && selectedMatch.status === 'live' && !isUsingSamplePreview && (
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={() => onSimulateBall(selectedMatch.id)}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#08111F]/70 backdrop-blur-sm px-4 py-2.5 text-sm font-medium text-white hover:bg-[#15253D] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 text-emerald-400" />
                    {simulating ? 'Bowling…' : 'Bowl Next Ball'}
                  </button>
                )}
                {isAdmin && isUsingSamplePreview && (
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="inline-flex items-center gap-2 rounded-lg border border-sky-400/50 bg-[#08111F]/70 backdrop-blur-sm px-4 py-2.5 text-sm font-medium text-sky-200 hover:bg-[#15253D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Seed Matches in Admin
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Live scoreboard readout */}
          <div className="lg:col-span-5 flex flex-col justify-between border-t lg:border-t-0 lg:border-l border-[#223654] bg-[#0B1526]/95 p-6 sm:p-8 space-y-6">
            {activeInnings ? (
              <>
                <div className="space-y-4">
                  {firstInnings && (
                    <div className="flex items-baseline justify-between border-b border-[#223654]/70 pb-3">
                      <span className="text-sm font-medium text-slate-300">
                        {firstInnings.teamCode} 1st Innings
                      </span>
                      <span className="font-display text-2xl font-bold text-slate-200 tabular-nums">
                        {firstInnings.runs}/{firstInnings.wickets}{' '}
                        <span className="font-mono text-xs font-normal text-slate-400">
                          ({formatOvers(firstInnings.balls)})
                        </span>
                      </span>
                    </div>
                  )}

                  <div className="flex items-baseline justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-emerald-400">
                        {battingTeam.name} batting
                      </div>
                      <div className="font-display text-5xl sm:text-6xl font-bold text-white tabular-nums tracking-tight leading-none mt-1">
                        {activeInnings.runs}/{activeInnings.wickets}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums space-y-1">
                      <div className="text-lg font-semibold text-slate-100">
                        {formatOvers(activeInnings.balls)} ov
                      </div>
                      <div className="text-xs text-slate-400">
                        CRR {crr.toFixed(2)}
                        {rrr > 0 ? ` · RRR ${rrr.toFixed(2)}` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Active batters */}
                  <div className="divide-y divide-[#223654]/60 border-t border-b border-[#223654]/60 text-xs">
                    {activeInnings.batting
                      .filter((b) => b.isNotOut)
                      .slice(0, 2)
                      .map((batter) => (
                        <div key={batter.id} className="flex items-center justify-between py-2.5">
                          <span className="font-medium text-slate-100">
                            {batter.name}
                            {batter.isOnStrike && (
                              <span className="ml-1 text-emerald-400">*</span>
                            )}
                          </span>
                          <span className="font-mono text-slate-200 tabular-nums">
                            {batter.runs} ({batter.balls}) · {batter.fours}×4, {batter.sixes}×6
                          </span>
                        </div>
                      ))}
                  </div>
                </div>

                <div className="space-y-4">
                  {/* Current over strip */}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-slate-400 shrink-0">This over</span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {currentOverOutcomes.map((val, i) => (
                        <span
                          key={`${val}-${i}`}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-md font-mono text-xs font-semibold tabular-nums ${getBallBadgeClasses(
                            val,
                          )}`}
                        >
                          {val}
                        </span>
                      ))}
                    </div>
                  </div>

                  <WinProbabilityBar
                    battingTeam={battingTeam}
                    bowlingTeam={bowlingTeam}
                    battingWinPct={winProb.battingWinPct}
                    bowlingWinPct={winProb.bowlingWinPct}
                  />
                </div>
              </>
            ) : (
              <div className="flex h-full flex-col justify-center space-y-3 text-center py-8">
                <p className="font-display text-2xl font-bold text-slate-100">
                  Match starts {selectedMatch.startTime}
                </p>
                <p className="text-sm text-slate-400 max-w-xs mx-auto">
                  {selectedMatch.venue.pitchReport}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Match switcher strip */}
      <section aria-label="Match fixtures" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl font-bold tracking-wide text-slate-100">
            Matches Around the Ground
          </h2>
          <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            {matches.length} fixtures · {isUsingSamplePreview ? 'Sample preview' : 'Live Firestore'}
          </span>
        </div>

        <div
          className={`grid gap-4 sm:grid-cols-2 ${
            matches.length === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
          }`}
        >
          {matches.map((m) => {
            const isSelected = m.id === selectedMatch.id;
            const innA = m.innings.find((i) => i.teamCode === m.teamA.code);
            const innB = m.innings.find((i) => i.teamCode === m.teamB.code);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatch(m.id)}
                className={`text-left rounded-xl border p-4 transition-colors cursor-pointer space-y-3 ${
                  isSelected
                    ? 'border-emerald-500/80 bg-[#13253E]'
                    : 'border-[#223654] bg-[#0F1C30] hover:border-slate-500 hover:bg-[#132238]'
                }`}
              >
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    {m.format} · {m.matchNumber}
                  </span>
                  <span
                    className={
                      m.status === 'live'
                        ? 'text-emerald-400 font-semibold'
                        : m.status === 'completed'
                          ? 'text-sky-300 font-medium'
                          : 'text-amber-300 font-medium'
                    }
                  >
                    {m.status === 'live' ? 'Live' : m.status === 'completed' ? 'Result' : 'Soon'}
                  </span>
                </div>

                <div className="space-y-2 text-sm tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-100">{m.teamA.shortName}</span>
                    <span className="font-mono text-slate-200">
                      {innA ? `${innA.runs}/${innA.wickets} (${formatOvers(innA.balls)})` : 'Yet to bat'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-100">{m.teamB.shortName}</span>
                    <span className="font-mono text-slate-200">
                      {innB ? `${innB.runs}/${innB.wickets} (${formatOvers(innB.balls)})` : 'Yet to bat'}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-400 truncate border-t border-[#223654]/70 pt-2">
                  {m.statusNote}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Demo Simulator & Missed-Ball Replay Controls */}
      {isDemo && (
        <DemoReplayBar
          simulatorStatus={demoStatus}
          lastSeenSeq={demoLastSeenSeq}
          missedCount={demoMissedCount}
          socketConnected={socketConnected}
          connectedFans={connectedFans}
          busy={demoBusy}
          onPauseToggle={onDemoPauseToggle}
          onStepBall={onDemoStep}
          onReset={onDemoReset}
          onCatchUp={onDemoCatchUp}
          onReplayFrameChange={setReplayFrame}
        />
      )}

      {/* Main 2-column dashboard split */}
      <div className="grid gap-8 lg:grid-cols-12 items-start">
        {/* Left: Live ball-by-ball commentary preview */}
        <section className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-bold tracking-wide text-slate-100">
              Latest Commentary
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('match')}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              Full commentary
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <CommentaryFeed
            events={selectedMatch.commentary}
            matchId={selectedMatch.id}
            maxItems={5}
            showFilters={false}
            highlightSeq={replayFrame?.seq ?? null}
          />
        </section>

        {/* Right: Quick action rail (AI Studio, Fan Points, Leaderboard preview) */}
        <aside className="lg:col-span-5 space-y-6">
          {/* AI Match Intelligence feature card */}
          <div className="relative overflow-hidden rounded-xl border border-[#223654] bg-[#0F1C30]">
            <div className="h-32 relative">
              <MatchImage
                src="/src/assets/images/ai_cricket_analytics_1798126660743.jpg"
                alt="Cricket ball resting on green turf under floodlights"
                className="w-full h-full object-cover"
                fallbackLabel="AI Match Analyst"
              />
              <div
                className="absolute inset-0 bg-gradient-to-t from-[#0F1C30] via-[#0F1C30]/55 to-transparent"
                aria-hidden="true"
              />
            </div>
            <div className="p-5 pt-2 space-y-3">
              <h3 className="font-display text-2xl font-bold text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-sky-400" aria-hidden="true" />
                AI Ask the Match &amp; Summary
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Ask tactical questions grounded in live wickets, run rates, and partnerships, or
                generate a concise innings breakdown.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('ai')}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Open AI Studio
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('match')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#223654] bg-[#15253D] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-[#1B2F4D] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                  Fan Chat
                </button>
              </div>
            </div>
          </div>

          {/* Points-only leaderboard snapshot */}
          <div className="rounded-xl border border-[#223654] bg-[#0F1C30] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xl font-bold text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                Prediction Leaders
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('leaderboard')}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer whitespace-nowrap"
              >
                Full table
              </button>
            </div>
            <div className="divide-y divide-[#223654]/60 text-sm">
              {leaderboard.slice(0, 4).map((entry) => (
                <div key={entry.userId} className="flex items-center justify-between py-2.5 gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-xs font-semibold text-slate-400 w-5 tabular-nums">
                      #{entry.rank}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 truncate">{entry.name}</div>
                      <div className="text-xs text-slate-400 tabular-nums">
                        {entry.favoriteTeam} · {entry.accuracy}% accuracy
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-semibold text-emerald-400 tabular-nums shrink-0">
                    {entry.points.toLocaleString()} pts
                  </span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('predictions')}
              className="w-full rounded-lg border border-emerald-500/40 bg-emerald-600/10 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-600/20 transition-colors cursor-pointer"
            >
              Make a Points-Only Prediction
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
