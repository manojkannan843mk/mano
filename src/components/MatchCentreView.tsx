import { useState } from 'react';
import { Play, MapPin, CloudSun, Users, ShieldCheck } from 'lucide-react';
import { CommentaryFeed } from './CommentaryFeed';
import { ScorecardTable } from './ScorecardTable';
import { FanChatPanel } from './FanChatPanel';
import { ManhattanChart, WinProbabilityBar } from './ScoreCharts';
import { DemoReplayBar } from './DemoReplayBar';
import type {
  AiInningsSummary,
  CricketMatch,
  NavSection,
  ReplayBallFrame,
  SimulatorStatus,
  UserProfile,
} from '../types/cricket';
import { detectLatestCompletedInnings } from '../utils/aiContext';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  computeWinProbability,
  formatOvers,
  getBallBadgeClasses,
} from '../utils/cricket';

type MatchTab = 'commentary' | 'scorecard' | 'partnerships' | 'info' | 'chat';

interface MatchCentreViewProps {
  match: CricketMatch;
  matches: CricketMatch[];
  user: UserProfile | null;
  isUsingSamplePreview: boolean;
  simulating: boolean;
  demoStatus: SimulatorStatus | null;
  demoLastSeenSeq: number;
  demoMissedCount: number;
  demoBusy: boolean;
  socketConnected?: boolean;
  connectedFans?: number;
  autoDemoSummary?: AiInningsSummary | null;
  onDemoPauseToggle: () => void;
  onDemoStep: () => void;
  onDemoReset: () => void;
  onDemoCatchUp: (latestSeq: number) => void;
  onSelectMatch: (matchId: string) => void;
  onSimulateBall: (matchId: string) => void;
  onNavigate: (section: NavSection) => void;
}

const MATCH_TABS: Array<{ id: MatchTab; label: string }> = [
  { id: 'commentary', label: 'Commentary' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'partnerships', label: 'Partnerships' },
  { id: 'info', label: 'Match Info' },
  { id: 'chat', label: 'Fan Chat' },
];

export function MatchCentreView({
  match,
  matches,
  user,
  isUsingSamplePreview,
  simulating,
  demoStatus,
  demoLastSeenSeq,
  demoMissedCount,
  demoBusy,
  socketConnected,
  connectedFans,
  autoDemoSummary = null,
  onDemoPauseToggle,
  onDemoStep,
  onDemoReset,
  onDemoCatchUp,
  onSelectMatch,
  onSimulateBall,
  onNavigate,
}: MatchCentreViewProps) {
  const [activeTab, setActiveTab] = useState<MatchTab>('commentary');
  const [replayFrame, setReplayFrame] = useState<ReplayBallFrame | null>(null);
  const isAdmin = user?.role === 'admin' && Boolean(user.emailVerified);
  const isDemo = match.id === 'demo';
  const latestCompletedInnings = detectLatestCompletedInnings(match);

  const activeInnings =
    match.innings.length > 0 ? match.innings[match.innings.length - 1] : null;
  const firstInnings = match.innings.length > 1 ? match.innings[0] : null;
  const battingTeam =
    activeInnings?.teamCode === match.teamB.code ? match.teamB : match.teamA;
  const bowlingTeam =
    battingTeam.code === match.teamA.code ? match.teamB : match.teamA;

  const ballsRemaining = activeInnings
    ? Math.max(0, match.totalOvers * 6 - activeInnings.balls)
    : match.totalOvers * 6;
  const crr = activeInnings ? calculateRunRate(activeInnings.runs, activeInnings.balls) : 0;
  const rrr =
    activeInnings && match.target !== null
      ? calculateRequiredRunRate(match.target, activeInnings.runs, ballsRemaining)
      : 0;
  const winProb = activeInnings
    ? computeWinProbability({
        battingRuns: activeInnings.runs,
        target: match.target,
        wicketsLost: activeInnings.wickets,
        ballsRemaining,
        totalOvers: match.totalOvers,
      })
    : { battingWinPct: 50, bowlingWinPct: 50 };

  const currentOver =
    activeInnings && activeInnings.overSummaries.length > 0
      ? activeInnings.overSummaries[activeInnings.overSummaries.length - 1]
      : null;

  return (
    <div className="space-y-6">
      {/* Match quick selector bar */}
      <div className="flex flex-wrap items-center gap-2">
        {matches.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onSelectMatch(m.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              m.id === match.id
                ? 'border-emerald-500 bg-emerald-600/20 text-emerald-200'
                : 'border-[#223654] bg-[#0F1C30] text-slate-300 hover:border-slate-500'
            }`}
          >
            {m.id === 'demo' ? 'DEMO · ' : ''}
            {m.teamB.shortName} vs {m.teamA.shortName} ·{' '}
            {m.status === 'live' ? 'Live' : m.status === 'completed' ? 'Final' : 'Upcoming'}
          </button>
        ))}
      </div>

      {/* Full Live Scoreboard Banner */}
      <section className="rounded-2xl border border-[#223654] bg-[#0F1C30] p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
              <span className={match.status === 'live' ? 'text-emerald-400 font-semibold' : 'text-sky-300 font-medium'}>
                {match.status === 'live' ? 'Live' : match.status === 'completed' ? 'Completed' : 'Upcoming'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{match.series}</span>
              <span aria-hidden="true">·</span>
              <span>{match.matchNumber}</span>
              <span aria-hidden="true">·</span>
              <span>{match.venue.stadium}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight">
              {match.teamB.name} vs {match.teamA.name}
            </h1>
            <p className="text-sm text-emerald-300 font-medium">{match.statusNote}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdmin && match.status === 'live' && !isUsingSamplePreview && (
              <button
                type="button"
                disabled={simulating}
                onClick={() => onSimulateBall(match.id)}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {simulating ? 'Bowling…' : 'Bowl Next Ball'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('ai')}
              className="rounded-lg border border-[#223654] bg-[#15253D] px-4 py-2.5 text-xs font-semibold text-slate-100 hover:bg-[#1B2F4D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ask AI About Match
            </button>
          </div>
        </div>

        {/* Scores row */}
        {activeInnings && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 border-t border-[#223654] pt-5 tabular-nums">
            <div>
              <div className="text-xs text-slate-400">
                {battingTeam.name} {firstInnings ? '(Chasing)' : '(1st Inn)'}
              </div>
              <div className="font-display text-4xl font-bold text-white leading-tight mt-0.5">
                {activeInnings.runs}/{activeInnings.wickets}
                <span className="ml-2 font-mono text-sm font-normal text-slate-400">
                  {formatOvers(activeInnings.balls)} ov
                </span>
              </div>
            </div>

            {firstInnings && (
              <div>
                <div className="text-xs text-slate-400">{firstInnings.teamCode} (Target {match.target})</div>
                <div className="font-display text-3xl font-bold text-slate-200 leading-tight mt-1">
                  {firstInnings.runs}/{firstInnings.wickets}
                  <span className="ml-2 font-mono text-sm font-normal text-slate-400">
                    {formatOvers(firstInnings.balls)} ov
                  </span>
                </div>
              </div>
            )}

            <div>
              <div className="text-xs text-slate-400">Run Rates</div>
              <div className="font-mono text-lg font-semibold text-slate-100 mt-1.5">
                CRR {crr.toFixed(2)}
                {rrr > 0 && <span className="text-sky-400"> · RRR {rrr.toFixed(2)}</span>}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-400 mb-1.5">
                Over {currentOver?.overNumber ?? '-'} · {currentOver?.bowler ?? '—'}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {currentOver?.outcomes.map((val, idx) => (
                  <span
                    key={`${val}-${idx}`}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md font-mono text-xs font-semibold ${getBallBadgeClasses(
                      val,
                    )}`}
                  >
                    {val}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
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

      {/* Main Content Split */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left 8 columns: Tabbed views */}
        <div className="lg:col-span-8 space-y-5">
          <div
            role="tablist"
            aria-label="Match centre sections"
            className="flex items-center gap-1 overflow-x-auto scrollbar-thin border-b border-[#223654]"
          >
            {MATCH_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative px-4 py-3 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-400 rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {latestCompletedInnings && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-[#0F1C30] px-4 py-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-emerald-300">
                  {latestCompletedInnings.label} Complete · {latestCompletedInnings.scoreLine}
                </div>
                <p className="text-xs text-slate-300">
                  {isDemo && autoDemoSummary
                    ? autoDemoSummary.headline
                    : 'AI Innings Summary with three key highlights is ready.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('ai')}
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                View AI Summary
              </button>
            </div>
          )}

          {activeTab === 'commentary' && (
            <div className="space-y-6">
              {activeInnings && (
                <div className="rounded-xl border border-[#223654] bg-[#0F1C30] p-5">
                  <ManhattanChart innings={activeInnings} teamLabel={battingTeam.name} />
                </div>
              )}
              <CommentaryFeed
                events={match.commentary}
                matchId={match.id}
                highlightSeq={replayFrame?.seq ?? null}
              />
            </div>
          )}

          {activeTab === 'scorecard' && <ScorecardTable match={match} />}

          {activeTab === 'partnerships' && (
            <div className="rounded-xl border border-[#223654] bg-[#0F1C30] p-5 space-y-4">
              <h3 className="font-display text-xl font-bold text-white">Partnership Breakdown</h3>
              {match.partnerships.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">
                  Partnership stats will appear once the match starts.
                </p>
              ) : (
                <div className="divide-y divide-[#223654]/70">
                  {match.partnerships.map((p, idx) => {
                    const shareA = p.totalRuns > 0 ? Math.round((p.batterARuns / p.totalRuns) * 100) : 50;
                    const shareB = 100 - shareA;
                    return (
                      <div key={`${p.wicketLabel}-${idx}`} className="py-4 space-y-2">
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span className={p.isCurrent ? 'text-emerald-400 font-semibold' : ''}>
                            {p.wicketLabel}
                          </span>
                          <span className="font-mono text-white font-semibold tabular-nums">
                            {p.totalRuns} runs ({p.totalBalls} balls)
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-sm text-slate-100 tabular-nums">
                          <span>
                            {p.batterA}{' '}
                            <span className="font-mono text-xs text-slate-400">
                              {p.batterARuns} ({p.batterABalls})
                            </span>
                          </span>
                          <span>
                            {p.batterB}{' '}
                            <span className="font-mono text-xs text-slate-400">
                              {p.batterBRuns} ({p.batterBBalls})
                            </span>
                          </span>
                        </div>
                        <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#15253D]">
                          <div className="bg-emerald-500" style={{ width: `${shareA}%` }} />
                          <div className="bg-sky-500" style={{ width: `${shareB}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'info' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#223654] bg-[#0F1C30] p-5 grid gap-5 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="text-xs text-slate-400 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    Venue
                  </div>
                  <div className="text-sm font-medium text-white">
                    {match.venue.stadium}, {match.venue.city}
                  </div>
                  <div className="text-xs text-slate-400">Capacity: {match.venue.capacity}</div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-slate-400 flex items-center gap-1.5">
                    <CloudSun className="w-3.5 h-3.5 text-sky-400" />
                    Weather &amp; Toss
                  </div>
                  <div className="text-sm font-medium text-white">{match.venue.weather}</div>
                  <div className="text-xs text-slate-400">{match.venue.toss}</div>
                </div>
                <div className="sm:col-span-2 border-t border-[#223654]/70 pt-4 space-y-1">
                  <div className="text-xs text-slate-400">Pitch Report &amp; Average Score</div>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {match.venue.pitchReport} Average 1st innings score at this ground is{' '}
                    <span className="font-mono font-semibold text-white tabular-nums">
                      {match.venue.avgFirstInnings}
                    </span>
                    .
                  </p>
                </div>
                <div className="sm:col-span-2 border-t border-[#223654]/70 pt-4 text-xs text-slate-400">
                  Match Officials: <span className="text-slate-200">{match.venue.umpires}</span>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  { team: match.teamB, players: match.playingXI.teamB },
                  { team: match.teamA, players: match.playingXI.teamA },
                ].map(({ team, players }) => (
                  <div
                    key={team.code}
                    className="rounded-xl border border-[#223654] bg-[#0F1C30] p-5 space-y-3"
                  >
                    <h4 className="font-display text-lg font-bold text-white flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-400" />
                      {team.name} Playing XI
                    </h4>
                    <ol className="divide-y divide-[#223654]/50 text-sm text-slate-200">
                      {players.map((p, i) => (
                        <li key={p} className="flex items-center gap-3 py-1.5">
                          <span className="font-mono text-xs text-slate-500 w-5 tabular-nums">
                            {i + 1}
                          </span>
                          <span>{p}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'chat' && (
            <FanChatPanel
              matchId={match.id}
              matchLabel={`${match.teamB.shortName} vs ${match.teamA.shortName}`}
              user={user}
              isUsingSamplePreview={isUsingSamplePreview}
              onRequestAuth={() => onNavigate('auth')}
            />
          )}
        </div>

        {/* Right 4 columns: Live Momentum & Quick Prediction CTA */}
        <aside className="lg:col-span-4 space-y-5">
          {activeInnings && (
            <div className="rounded-xl border border-[#223654] bg-[#0F1C30] p-5 space-y-4">
              <h3 className="font-display text-xl font-bold text-white">Live Momentum</h3>
              <WinProbabilityBar
                battingTeam={battingTeam}
                bowlingTeam={bowlingTeam}
                battingWinPct={winProb.battingWinPct}
                bowlingWinPct={winProb.bowlingWinPct}
              />
              {match.target !== null && (
                <div className="border-t border-[#223654] pt-3 grid grid-cols-2 gap-3 text-center tabular-nums">
                  <div>
                    <div className="text-xs text-slate-400">Runs Needed</div>
                    <div className="font-display text-3xl font-bold text-white">
                      {Math.max(0, match.target - activeInnings.runs)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Balls Left</div>
                    <div className="font-display text-3xl font-bold text-emerald-400">
                      {ballsRemaining}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="rounded-xl border border-[#223654] bg-[#0F1C30] p-5 space-y-3">
            <h3 className="font-display text-xl font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
              Play Points Predictor
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Predict runs on the next ball or over to climb the fan leaderboard. Free points only —
              no real money, deposits, or betting.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('predictions')}
              className="w-full rounded-lg bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
            >
              Open Run Predictor
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
