import type { CricketMatch, PredictionOption, PredictionRecord } from '../types/cricket';

export type OverBucketId = 'bucket_0_5' | 'bucket_6_10' | 'bucket_11_plus';

export const NEXT_OVER_BUCKET_OPTIONS: PredictionOption[] = [
  {
    id: 'bucket_0_5',
    label: '0-5 Runs',
    description: 'Tight defensive over or wicket pressure',
    multiplier: 2.5,
  },
  {
    id: 'bucket_6_10',
    label: '6-10 Runs',
    description: 'Balanced scoring over with singles and a boundary',
    multiplier: 1.85,
  },
  {
    id: 'bucket_11_plus',
    label: '11+ Runs',
    description: 'Explosive over with multiple boundaries',
    multiplier: 2.4,
  },
];

export interface OverPredictionWindow {
  currentOverNumber: number; // 1-based over currently in progress (or next if balls%6===0)
  ballsBowledInCurrentOver: number; // 0..5
  currentOverLocked: boolean; // true once >= 1 legal ball bowled in current over
  targetOverNumber: number; // 1-based over fans can predict right now
  targetRef: string; // e.g. "Over 5"
  open: boolean;
  reason?: string;
}

export function getOverBucketForRuns(runsInOver: number): OverBucketId {
  if (runsInOver <= 5) return 'bucket_0_5';
  if (runsInOver <= 10) return 'bucket_6_10';
  return 'bucket_11_plus';
}

export function getOverPredictionWindow(match: CricketMatch): OverPredictionWindow {
  const inn =
    match.innings.length > 0 ? match.innings[match.innings.length - 1] : null;
  const totalBalls = inn?.balls ?? 0;
  const currentOverIndex = Math.floor(totalBalls / 6);
  const ballsIntoOver = totalBalls % 6;
  const currentOverNumber = currentOverIndex + 1;
  const currentOverLocked = ballsIntoOver > 0;
  const targetOverNumber = currentOverLocked
    ? currentOverNumber + 1
    : currentOverNumber;

  if (match.status !== 'live') {
    return {
      currentOverNumber,
      ballsBowledInCurrentOver: ballsIntoOver,
      currentOverLocked: true,
      targetOverNumber,
      targetRef: `Over ${targetOverNumber}`,
      open: false,
      reason:
        match.status === 'completed'
          ? 'Match completed. Predictions are closed.'
          : 'Predictions open once the match goes live.',
    };
  }

  if (targetOverNumber > match.totalOvers) {
    return {
      currentOverNumber,
      ballsBowledInCurrentOver: ballsIntoOver,
      currentOverLocked: true,
      targetOverNumber,
      targetRef: `Over ${match.totalOvers}`,
      open: false,
      reason: 'Final over is already underway. No more overs left to predict.',
    };
  }

  return {
    currentOverNumber,
    ballsBowledInCurrentOver: ballsIntoOver,
    currentOverLocked,
    targetOverNumber,
    targetRef: `Over ${targetOverNumber}`,
    open: true,
  };
}

export function isOverStarted(match: CricketMatch, targetOverNumber: number): boolean {
  const inn =
    match.innings.length > 0 ? match.innings[match.innings.length - 1] : null;
  const totalBalls = inn?.balls ?? 0;
  const overStartBall = (targetOverNumber - 1) * 6;
  return totalBalls > overStartBall;
}

export function hasUserPredictedOver(
  predictions: PredictionRecord[],
  userId: string,
  matchId: string,
  targetRef: string,
): boolean {
  return predictions.some(
    (p) =>
      p.userId === userId &&
      p.matchId === matchId &&
      p.market === 'next_over' &&
      p.targetRef === targetRef,
  );
}
