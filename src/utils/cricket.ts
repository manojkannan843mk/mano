import type {
  BallEvent,
  BallEventType,
  CommentaryFilter,
  LeaderboardEntry,
  PredictionRecord,
} from '../types/cricket';

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInCurrentOver = safeBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0 || runs < 0) {
    return 0;
  }
  const overs = legalBalls / 6;
  return Number((runs / overs).toFixed(2));
}

export function calculateRequiredRunRate(
  target: number | null,
  currentRuns: number,
  remainingBalls: number,
): number {
  if (target === null) {
    return 0;
  }
  const needed = target - currentRuns;
  if (needed <= 0) {
    return 0;
  }
  if (remainingBalls <= 0) {
    return 99.99;
  }
  return Number(((needed / remainingBalls) * 6).toFixed(2));
}

export function calculateStrikeRate(runs: number, balls: number): string {
  if (balls <= 0) {
    return '0.0';
  }
  return ((runs / balls) * 100).toFixed(1);
}

export function calculateEconomy(runs: number, balls: number): string {
  if (balls <= 0) {
    return '0.00';
  }
  return (runs / (balls / 6)).toFixed(2);
}

export function computeWinProbability(params: {
  battingRuns: number;
  target: number | null;
  wicketsLost: number;
  ballsRemaining: number;
  totalOvers: number;
}): { battingWinPct: number; bowlingWinPct: number } {
  const { battingRuns, target, wicketsLost, ballsRemaining, totalOvers } = params;

  if (target === null) {
    const oversBowled = Math.max(1, totalOvers * 6 - ballsRemaining) / 6;
    const crr = battingRuns / oversBowled;
    const projectedScore = crr * totalOvers - wicketsLost * 5;
    const parScore = totalOvers <= 20 ? 172 : 278;
    const delta = (projectedScore - parScore) * 0.9;
    const battingWinPct = Math.round(Math.min(92, Math.max(8, 50 + delta)));
    return { battingWinPct, bowlingWinPct: 100 - battingWinPct };
  }

  const runsNeeded = target - battingRuns;
  if (runsNeeded <= 0) {
    return { battingWinPct: 99, bowlingWinPct: 1 };
  }
  if (wicketsLost >= 10 || ballsRemaining <= 0) {
    return { battingWinPct: 1, bowlingWinPct: 99 };
  }

  const rrr = (runsNeeded / ballsRemaining) * 6;
  const parRate = totalOvers <= 20 ? 8.8 : 6.1;
  const wicketsInHand = 10 - wicketsLost;
  const wicketFactor = (wicketsInHand - 5) * 6.5;
  const rateFactor = (parRate - rrr) * 7.8;
  const pressure = runsNeeded <= 18 && wicketsInHand >= 4 ? 10 : 0;

  const raw = 50 + wicketFactor + rateFactor + pressure;
  const battingWinPct = Math.round(Math.min(95, Math.max(5, raw)));
  return { battingWinPct, bowlingWinPct: 100 - battingWinPct };
}

export function filterCommentary(
  events: BallEvent[],
  filter: CommentaryFilter,
): BallEvent[] {
  if (filter === 'all') {
    return events;
  }
  if (filter === 'boundaries') {
    return events.filter((e) => e.eventType === 'four' || e.eventType === 'six');
  }
  if (filter === 'wickets') {
    return events.filter((e) => e.eventType === 'wicket');
  }
  return events.filter((e) => e.eventType === 'dot');
}

export interface BallResolutionOutcome {
  eventType: BallEventType;
  runsScored: number;
  overRuns?: number;
}

export function resolvePredictionOutcome(
  prediction: Pick<PredictionRecord, 'market' | 'pickId' | 'stakePoints' | 'multiplier'>,
  outcome: BallResolutionOutcome,
): { won: boolean; awardedPoints: number; note: string } {
  const safeStake = Math.max(0, Math.floor(prediction.stakePoints));
  const payout = Math.round(safeStake * prediction.multiplier);

  if (prediction.market === 'next_ball') {
    const isBoundary = outcome.eventType === 'four' || outcome.eventType === 'six';
    const isSingleDouble =
      (outcome.eventType === 'run' || outcome.eventType === 'wide' || outcome.eventType === 'noball') &&
      outcome.runsScored >= 1 &&
      outcome.runsScored <= 3;

    let won = false;
    switch (prediction.pickId) {
      case 'dot':
        won = outcome.eventType === 'dot';
        break;
      case 'single_double':
        won = isSingleDouble;
        break;
      case 'boundary':
        won = isBoundary;
        break;
      case 'wicket':
        won = outcome.eventType === 'wicket';
        break;
      default:
        won = false;
    }

    const eventText =
      outcome.eventType === 'wicket'
        ? 'Wicket fell'
        : outcome.eventType === 'dot'
          ? 'Dot ball'
          : `${outcome.runsScored} run${outcome.runsScored === 1 ? '' : 's'}`;

    return {
      won,
      awardedPoints: won ? payout : 0,
      note: won
        ? `Hit! ${eventText} matched your call (+${payout} pts).`
        : `Missed. ${eventText} on the delivery.`,
    };
  }

  const totalOverRuns = outcome.overRuns ?? outcome.runsScored;
  let won = false;
  switch (prediction.pickId) {
    case 'bucket_0_5':
      won = totalOverRuns >= 0 && totalOverRuns <= 5;
      break;
    case 'bucket_6_10':
      won = totalOverRuns >= 6 && totalOverRuns <= 10;
      break;
    case 'bucket_11_plus':
      won = totalOverRuns >= 11;
      break;
    case 'low_0_6':
      won = totalOverRuns >= 0 && totalOverRuns <= 6;
      break;
    case 'mid_7_12':
      won = totalOverRuns >= 7 && totalOverRuns <= 12;
      break;
    case 'high_13_plus':
      won = totalOverRuns >= 13;
      break;
    default:
      won = false;
  }

  return {
    won,
    awardedPoints: won ? payout : 0,
    note: won
      ? `Spot on! Over finished with ${totalOverRuns} runs (+${payout} pts).`
      : `Over finished with ${totalOverRuns} runs.`,
  };
}

export function buildLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  const normalized = entries.map((entry) => ({
    ...entry,
    accuracy:
      entry.predictionsTotal > 0
        ? Math.round((entry.predictionsWon / entry.predictionsTotal) * 100)
        : 0,
  }));

  normalized.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
    return b.streak - a.streak;
  });

  let currentRank = 1;
  return normalized.map((entry, idx) => {
    if (
      idx > 0 &&
      (entry.points !== normalized[idx - 1].points ||
        entry.accuracy !== normalized[idx - 1].accuracy)
    ) {
      currentRank = idx + 1;
    }
    return {
      ...entry,
      rank: currentRank,
    };
  });
}

export function getBallBadgeClasses(eventType: BallEventType | string): string {
  switch (eventType) {
    case 'four':
    case '4':
      return 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40';
    case 'six':
    case '6':
      return 'bg-sky-500/20 text-sky-300 border border-sky-400/40';
    case 'wicket':
    case 'W':
      return 'bg-red-500/20 text-red-300 border border-red-400/40';
    case 'wide':
    case 'noball':
    case 'Wd':
    case 'Nb':
      return 'bg-amber-500/20 text-amber-200 border border-amber-400/40';
    case 'dot':
    case '0':
      return 'bg-slate-800/90 text-slate-400 border border-slate-700';
    default:
      return 'bg-[#15253D] text-slate-100 border border-[#2A4266]';
  }
}

export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
