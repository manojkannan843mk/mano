import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getOverBucketForRuns,
  getOverPredictionWindow,
  hasUserPredictedOver,
  isOverStarted,
} from './predictions';
import { resolvePredictionOutcome } from './cricket';
import {
  applyDeliveryToMatch,
  createInitialDemoMatch,
  getScriptedDelivery,
} from './scoringEngine';

test('getOverBucketForRuns classifies 0-5, 6-10, and 11+ accurately', () => {
  assert.equal(getOverBucketForRuns(0), 'bucket_0_5');
  assert.equal(getOverBucketForRuns(5), 'bucket_0_5');
  assert.equal(getOverBucketForRuns(6), 'bucket_6_10');
  assert.equal(getOverBucketForRuns(10), 'bucket_6_10');
  assert.equal(getOverBucketForRuns(11), 'bucket_11_plus');
  assert.equal(getOverBucketForRuns(24), 'bucket_11_plus');
});

test('resolvePredictionOutcome awards points accurately for 0-5, 6-10, and 11+ buckets', () => {
  const lowWin = resolvePredictionOutcome(
    { market: 'next_over', pickId: 'bucket_0_5', stakePoints: 100, multiplier: 2.5 },
    { eventType: 'run', runsScored: 4, overRuns: 4 },
  );
  assert.equal(lowWin.won, true);
  assert.equal(lowWin.awardedPoints, 250);

  const midWin = resolvePredictionOutcome(
    { market: 'next_over', pickId: 'bucket_6_10', stakePoints: 100, multiplier: 1.85 },
    { eventType: 'run', runsScored: 8, overRuns: 8 },
  );
  assert.equal(midWin.won, true);
  assert.equal(midWin.awardedPoints, 185);

  const midMiss = resolvePredictionOutcome(
    { market: 'next_over', pickId: 'bucket_6_10', stakePoints: 100, multiplier: 1.85 },
    { eventType: 'run', runsScored: 11, overRuns: 11 },
  );
  assert.equal(midMiss.won, false);
  assert.equal(midMiss.awardedPoints, 0);

  const highWin = resolvePredictionOutcome(
    { market: 'next_over', pickId: 'bucket_11_plus', stakePoints: 100, multiplier: 2.4 },
    { eventType: 'run', runsScored: 14, overRuns: 14 },
  );
  assert.equal(highWin.won, true);
  assert.equal(highWin.awardedPoints, 240);
});

test('over locks once first legal ball is bowled and shifts target to next over', () => {
  let match = createInitialDemoMatch();
  // Before Over 1 starts: Over 1 is OPEN
  const w0 = getOverPredictionWindow(match);
  assert.equal(w0.open, true);
  assert.equal(w0.currentOverLocked, false);
  assert.equal(w0.targetOverNumber, 1);
  assert.equal(isOverStarted(match, 1), false);

  // Bowl 1 legal delivery -> Over 1 is LOCKED, target shifts to Over 2
  match = applyDeliveryToMatch(match, getScriptedDelivery(1), 1).match;
  const w1 = getOverPredictionWindow(match);
  assert.equal(w1.open, true);
  assert.equal(w1.currentOverLocked, true);
  assert.equal(w1.currentOverNumber, 1);
  assert.equal(w1.targetOverNumber, 2);
  assert.equal(isOverStarted(match, 1), true);
  assert.equal(isOverStarted(match, 2), false);
});

test('hasUserPredictedOver enforces one prediction per user per over', () => {
  const existing = [
    {
      id: 'p1',
      userId: 'u1',
      userName: 'Priya',
      matchId: 'demo',
      matchLabel: 'IND vs AUS',
      market: 'next_over' as const,
      pickId: 'bucket_6_10',
      pickLabel: '6-10 Runs',
      stakePoints: 100,
      multiplier: 1.85,
      potentialPoints: 185,
      awardedPoints: 0,
      targetRef: 'Over 4',
      status: 'pending' as const,
      createdAt: '19:30 IST',
    },
  ];
  assert.equal(hasUserPredictedOver(existing, 'u1', 'demo', 'Over 4'), true);
  assert.equal(hasUserPredictedOver(existing, 'u1', 'demo', 'Over 5'), false);
  assert.equal(hasUserPredictedOver(existing, 'u2', 'demo', 'Over 4'), false);
});
