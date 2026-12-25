import { useEffect, useState } from 'react';
import {
  Play,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Lock,
} from 'lucide-react';
import { api } from '../services/api';
import { placePredictionAtomic } from '../services/firestoreService';
import { extractFriendlyErrorMessage } from '../firebase';
import type {
  CricketMatch,
  LeaderboardEntry,
  NavSection,
  PredictionMarket,
  PredictionOption,
  PredictionRecord,
  UserProfile,
} from '../types/cricket';
import { formatOvers } from '../utils/cricket';
import {
  NEXT_OVER_BUCKET_OPTIONS,
  getOverPredictionWindow,
  hasUserPredictedOver,
} from '../utils/predictions';

interface PredictionsViewProps {
  matches: CricketMatch[];
  selectedMatch: CricketMatch;
  user: UserProfile | null;
  predictions: PredictionRecord[];
  liveDemoPredictions?: PredictionRecord[];
  liveDemoPoints?: number | null;
  isUsingSamplePreview: boolean;
  simulating: boolean;
  onSelectMatch: (matchId: string) => void;
  onSimulateBall: (matchId: string) => void;
  onLivePredictionPlaced?: (
    prediction: PredictionRecord,
    points: number,
    leaderboard: LeaderboardEntry[],
  ) => void;
  onNavigate: (section: NavSection) => void;
  onNotify: (message: string) => void;
}

const STAKE_PRESETS = [50, 100, 200, 300];

export function PredictionsView({
  matches,
  selectedMatch,
  user,
  predictions,
  liveDemoPredictions = [],
  liveDemoPoints = null,
  isUsingSamplePreview,
  simulating,
  onSelectMatch,
  onSimulateBall,
  onLivePredictionPlaced,
  onNavigate,
  onNotify,
}: PredictionsViewProps) {
  const [options, setOptions] = useState<Record<PredictionMarket, PredictionOption[]> | null>(null);
  const [market, setMarket] = useState<PredictionMarket>('next_over');
  const [selectedPickId, setSelectedPickId] = useState<string>('bucket_6_10');
  const [stake, setStake] = useState<number>(100);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin' && Boolean(user.emailVerified);
  const liveMatches = matches.filter((m) => m.status === 'live');
  const activeMatch =
    selectedMatch.status === 'live' ? selectedMatch : liveMatches[0] ?? selectedMatch;
  const isDemo = activeMatch.id === 'demo';

  useEffect(() => {
    api
      .getPredictionOptions()
      .then((res) => setOptions(res.options))
      .catch(() => {});
  }, []);

  const overWindow = getOverPredictionWindow(activeMatch);
  const history = isDemo
    ? liveDemoPredictions.filter((p) => p.matchId === 'demo')
    : predictions.filter((p) => p.matchId === activeMatch.id);

  const effectiveMarket: PredictionMarket = isDemo ? 'next_over' : market;
  const currentOptions =
    effectiveMarket === 'next_over'
      ? (options?.next_over?.length ? options.next_over : NEXT_OVER_BUCKET_OPTIONS)
      : (options?.next_ball ?? []);
  const activePick =
    currentOptions.find((o) => o.id === selectedPickId) ?? currentOptions[0];

  const effectiveUserId = user?.id ?? '';
  const alreadyPickedThisOver =
    Boolean(effectiveUserId) &&
    effectiveMarket === 'next_over' &&
    hasUserPredictedOver(history, effectiveUserId, activeMatch.id, overWindow.targetRef);

  const displayBalance = isDemo && liveDemoPoints !== null ? liveDemoPoints : user?.points ?? 1000;

  const handleMarketChange = (nextMarket: PredictionMarket) => {
    if (isDemo && nextMarket !== 'next_over') return;
    setMarket(nextMarket);
    const list =
      nextMarket === 'next_over'
        ? (options?.next_over?.length ? options.next_over : NEXT_OVER_BUCKET_OPTIONS)
        : options?.next_ball;
    if (list && list.length > 0) {
      setSelectedPickId(list[0].id);
    }
    setError(null);
  };

  const handleSubmit = async () => {
    if (!user) {
      onNavigate('auth');
      return;
    }
    if (!activePick) return;
    if (activeMatch.status !== 'live') {
      setError('Select a live match to submit a prediction.');
      return;
    }
    if (effectiveMarket === 'next_over' && !overWindow.open) {
      setError(overWindow.reason || 'Over predictions are locked right now.');
      return;
    }
    if (effectiveMarket === 'next_over' && alreadyPickedThisOver) {
      setError(`You already placed your prediction for ${overWindow.targetRef}. Only one pick per over is allowed.`);
      return;
    }
    if (displayBalance < stake) {
      setError('Not enough prediction points for this stake.');
      return;
    }

    // Live demo match: real-time server prediction engine + auto-settlement on over end
    if (isDemo) {
      setSubmitting(true);
      setError(null);
      try {
        const res = await api.placeLivePrediction({
          matchId: 'demo',
          userId: user.id,
          userName: user.name,
          favoriteTeam: user.favoriteTeam,
          avatarUrl: user.avatarUrl,
          pickId: activePick.id,
          targetOverNumber: overWindow.targetOverNumber,
          stakePoints: stake,
        });
        onLivePredictionPlaced?.(res.prediction, res.participant.points, res.leaderboard);
        onNotify(
          `Locked "${activePick.label}" for ${overWindow.targetRef} (${stake} pts). Settles automatically at end of over!`,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to lock prediction.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Firestore-backed matches
    if (!user.emailVerified) {
      setError('Please verify your email address to place predictions.');
      return;
    }
    if (isUsingSamplePreview) {
      setError('Live matches have not been published to Firestore yet. An admin can seed them from the Admin Console.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await placePredictionAtomic(user, activeMatch, effectiveMarket, activePick, stake);
      const inn = activeMatch.innings[activeMatch.innings.length - 1];
      const overNum = Math.floor((inn?.balls ?? 0) / 6);
      const nextBall = ((inn?.balls ?? 0) % 6) + 1;
      const targetRef =
        effectiveMarket === 'next_ball' ? `Over ${overNum}.${nextBall}` : overWindow.targetRef;
      onNotify(`Locked in "${activePick.label}" for ${targetRef} (${stake} pts).`);
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const inn =
    activeMatch.innings.length > 0
      ? activeMatch.innings[activeMatch.innings.length - 1]
      : null;

  const isLocked =
    !overWindow.open ||
    alreadyPickedThisOver ||
    (!isDemo && Boolean(user && (!user.emailVerified || isUsingSamplePreview)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-4xl font-bold text-white tracking-tight">
            Run Prediction Studio
          </h1>
          <p className="text-sm text-slate-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            Points-only fan game: predict next over&apos;s runs (0-5, 6-10, or 11+). Zero real money or betting.
          </p>
        </div>

        {user ? (
          <div className="rounded-xl border border-[#223654] bg-[#0F1C30] px-5 py-3 text-right tabular-nums">
            <div className="text-xs text-slate-400">Your Points Balance</div>
            <div className="font-display text-3xl font-bold text-emerald-400 leading-none mt-0.5">
              {displayBalance.toLocaleString()} pts
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('auth')}
            className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer whitespace-nowrap"
          >
            Sign In to Get 1,000 Free Points
          </button>
        )}
      </div>

      {/* Live match selector */}
      <div className="flex flex-wrap items-center gap-2">
        {liveMatches.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onSelectMatch(m.id)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              m.id === activeMatch.id
                ? 'border-emerald-500 bg-emerald-600/20 text-emerald-200'
                : 'border-[#223654] bg-[#0F1C30] text-slate-300 hover:border-slate-500'
            }`}
          >
            {m.id === 'demo' ? 'DEMO · ' : ''}
            {m.teamB.shortName} vs {m.teamA.shortName} ·{' '}
            {m.innings[m.innings.length - 1]
              ? `${m.innings[m.innings.length - 1].runs}/${m.innings[m.innings.length - 1].wickets} (${formatOvers(
                  m.innings[m.innings.length - 1].balls,
                )})`
              : 'Live'}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: Prediction Builder */}
        <section className="lg:col-span-7 rounded-2xl border border-[#223654] bg-[#0F1C30] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#223654] pb-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                {activeMatch.teamB.name} vs {activeMatch.teamA.name}
              </h2>
              <p className="text-xs text-slate-400 tabular-nums">
                {inn
                  ? `Score: ${inn.runs}/${inn.wickets} (${formatOvers(inn.balls)} ov) · One prediction per user per over`
                  : 'Waiting for match start'}
              </p>
            </div>
            {isAdmin && activeMatch.status === 'live' && !isDemo && !isUsingSamplePreview && (
              <button
                type="button"
                disabled={simulating}
                onClick={() => onSimulateBall(activeMatch.id)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#2A4266] bg-[#15253D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B2F4D] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 text-emerald-400" />
                {simulating ? 'Bowling…' : 'Bowl Next Ball'}
              </button>
            )}
          </div>

          {/* Live Over Lock Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#223654] bg-[#0B1526] px-4 py-3 text-xs">
            <div className="flex items-center gap-2">
              {overWindow.open ? (
                <Clock className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              )}
              <div>
                <span className="font-semibold text-white">
                  {overWindow.open
                    ? `Open for ${overWindow.targetRef}`
                    : `${overWindow.targetRef} Locked`}
                </span>
                <span className="text-slate-400 ml-1.5">
                  {overWindow.open
                    ? overWindow.currentOverLocked
                      ? `· Over ${overWindow.currentOverNumber} locked (${overWindow.ballsBowledInCurrentOver}/6 balls bowled)`
                      : '· Locks when the first ball is bowled'
                    : `· ${overWindow.reason}`}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1" aria-label="Balls bowled in current over">
              {[0, 1, 2, 3, 4, 5].map((pip) => (
                <span
                  key={pip}
                  className={`h-2 w-4 rounded-sm ${
                    pip < overWindow.ballsBowledInCurrentOver
                      ? 'bg-emerald-400'
                      : 'bg-[#1D314F]'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Market toggle (live demo focuses directly on next-over buckets) */}
          {!isDemo && (
            <div className="flex items-center gap-2 p-1 rounded-lg bg-[#08111F] w-fit">
              <button
                type="button"
                onClick={() => handleMarketChange('next_over')}
                className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  effectiveMarket === 'next_over'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Next Over Runs (0-5 / 6-10 / 11+)
              </button>
              <button
                type="button"
                onClick={() => handleMarketChange('next_ball')}
                className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  effectiveMarket === 'next_ball'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Next Ball Outcome
              </button>
            </div>
          )}

          {/* Options grid */}
          <div className={`grid gap-3 ${effectiveMarket === 'next_over' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            {currentOptions.map((opt) => {
              const selected = activePick?.id === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedPickId(opt.id)}
                  className={`text-left rounded-xl border p-4 transition-colors cursor-pointer space-y-1.5 ${
                    selected
                      ? 'border-emerald-400 bg-emerald-600/15'
                      : 'border-[#223654] bg-[#0B1526] hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-base font-bold text-white">{opt.label}</span>
                    <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                      {opt.multiplier}x
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-snug">{opt.description}</p>
                </button>
              );
            })}
          </div>

          {/* Points stake */}
          <div className="space-y-3 border-t border-[#223654] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <label htmlFor="stake-range" className="font-medium text-slate-200">
                Points to play (virtual only)
              </label>
              <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                {stake} pts → Win {Math.round(stake * (activePick?.multiplier ?? 2))} pts
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {STAKE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setStake(preset)}
                  className={`px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg transition-colors cursor-pointer tabular-nums ${
                    stake === preset
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#15253D] text-slate-300 hover:bg-[#1B2F4D]'
                  }`}
                >
                  {preset}
                </button>
              ))}
              <input
                id="stake-range"
                type="range"
                min={25}
                max={500}
                step={25}
                value={stake}
                onChange={(e) => setStake(Number(e.target.value))}
                className="flex-1 min-w-[140px] accent-emerald-500 cursor-pointer"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-400" role="alert">
              {error}
            </p>
          )}

          {alreadyPickedThisOver && (
            <p className="text-xs text-amber-300 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              You have already submitted your 1 allowed prediction for {overWindow.targetRef}.
            </p>
          )}

          <button
            type="button"
            disabled={submitting || isLocked}
            onClick={() => void handleSubmit()}
            className="w-full rounded-lg bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {!user
              ? 'Sign In to Lock Prediction'
              : alreadyPickedThisOver
                ? `Already Predicted ${overWindow.targetRef}`
                : !overWindow.open
                  ? 'Over Predictions Locked'
                  : submitting
                    ? 'Locking…'
                    : `Lock ${activePick?.label ?? ''} for ${overWindow.targetRef} (${stake} pts)`}
          </button>
        </section>

        {/* Right: Predictions Feed */}
        <section className="lg:col-span-5 rounded-2xl border border-[#223654] bg-[#0F1C30] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-bold text-white">
              {isDemo || isAdmin ? 'Over Predictions' : 'Your Picks'}
            </h2>
            <span className="text-xs text-slate-400 tabular-nums">{history.length} total</span>
          </div>

          {history.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              No predictions placed on this match yet. Lock your pick for {overWindow.targetRef} to win points and climb the leaderboard!
            </div>
          ) : (
            <div className="divide-y divide-[#223654]/70 max-h-[460px] overflow-y-auto scrollbar-thin pr-1">
              {history.map((rec) => (
                <div key={rec.id} className="py-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-100">
                      {rec.pickLabel}{' '}
                      <span className="font-normal text-slate-400">· {rec.targetRef}</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                        rec.status === 'won'
                          ? 'text-emerald-400'
                          : rec.status === 'lost'
                            ? 'text-red-400'
                            : 'text-amber-300'
                      }`}
                    >
                      {rec.status === 'won' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {rec.status === 'lost' && <XCircle className="w-3.5 h-3.5" />}
                      {rec.status === 'pending' && <Clock className="w-3.5 h-3.5" />}
                      {rec.status === 'won'
                        ? `+${rec.awardedPoints} pts`
                        : rec.status === 'lost'
                          ? 'Missed'
                          : 'Pending'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
                    <span>
                      {rec.userName} · Stake {rec.stakePoints} pts ({rec.multiplier}x)
                    </span>
                    <span>{rec.createdAt}</span>
                  </div>
                  {rec.resolutionNote && (
                    <p className="text-xs text-slate-300">{rec.resolutionNote}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
