import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOvers,
  calculateRunRate,
  calculateRequiredRunRate,
  calculateStrikeRate,
  calculateEconomy,
  computeWinProbability,
  filterCommentary,
  resolvePredictionOutcome,
  buildLeaderboard,
} from './cricket';
import type { BallEvent, LeaderboardEntry } from '../types/cricket';

test('formatOvers converts legal balls to overs.balls accurately', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(87), '14.3');
  assert.equal(formatOvers(120), '20.0');
});

test('calculateRunRate handles zero balls and partial overs', () => {
  assert.equal(calculateRunRate(0, 0), 0);
  assert.equal(calculateRunRate(150, 90), 10);
  assert.equal(calculateRunRate(142, 87), 9.79);
});

test('calculateRequiredRunRate calculates chase pressure correctly', () => {
  assert.equal(calculateRequiredRunRate(null, 100, 30), 0);
  assert.equal(calculateRequiredRunRate(180, 180, 6), 0);
  assert.equal(calculateRequiredRunRate(185, 142, 33), 7.82);
  assert.equal(calculateRequiredRunRate(185, 180, 0), 99.99);
});

test('calculateStrikeRate and calculateEconomy handle zero denominators', () => {
  assert.equal(calculateStrikeRate(45, 0), '0.0');
  assert.equal(calculateStrikeRate(54, 30), '180.0');
  assert.equal(calculateEconomy(10, 0), '0.00');
  assert.equal(calculateEconomy(28, 18), '9.33');
});

test('computeWinProbability stays bounded and responds to match state', () => {
  const won = computeWinProbability({
    battingRuns: 190,
    target: 185,
    wicketsLost: 3,
    ballsRemaining: 12,
    totalOvers: 20,
  });
  assert.equal(won.battingWinPct, 99);
  assert.equal(won.bowlingWinPct, 1);

  const balanced = computeWinProbability({
    battingRuns: 145,
    target: 185,
    wicketsLost: 3,
    ballsRemaining: 30,
    totalOvers: 20,
  });
  assert.ok(balanced.battingWinPct > 50 && balanced.battingWinPct < 96);
  assert.equal(balanced.battingWinPct + balanced.bowlingWinPct, 100);
});

test('resolvePredictionOutcome resolves next_ball and next_over with points only', () => {
  const boundaryWin = resolvePredictionOutcome(
    { market: 'next_ball', pickId: 'boundary', stakePoints: 100, multiplier: 2.5 },
    { eventType: 'four', runsScored: 4 },
  );
  assert.equal(boundaryWin.won, true);
  assert.equal(boundaryWin.awardedPoints, 250);

  const wicketMiss = resolvePredictionOutcome(
    { market: 'next_ball', pickId: 'wicket', stakePoints: 100, multiplier: 4.0 },
    { eventType: 'dot', runsScored: 0 },
  );
  assert.equal(wicketMiss.won, false);
  assert.equal(wicketMiss.awardedPoints, 0);

  const overWin = resolvePredictionOutcome(
    { market: 'next_over', pickId: 'mid_7_12', stakePoints: 120, multiplier: 2.0 },
    { eventType: 'run', runsScored: 1, overRuns: 10 },
  );
  assert.equal(overWin.won, true);
  assert.equal(overWin.awardedPoints, 240);
});

test('filterCommentary filters boundaries, wickets, and dots', () => {
  const sample: BallEvent[] = [
    {
      id: '1', over: 1, ballInOver: 1, overLabel: '1.1', batter: 'A', bowler: 'B',
      runsScored: 4, eventType: 'four', badgeLabel: '4', headline: '', description: '', timestamp: '', scoreAfter: '4/0',
    },
    {
      id: '2', over: 1, ballInOver: 2, overLabel: '1.2', batter: 'A', bowler: 'B',
      runsScored: 0, eventType: 'wicket', badgeLabel: 'W', headline: '', description: '', timestamp: '', scoreAfter: '4/1',
    },
    {
      id: '3', over: 1, ballInOver: 3, overLabel: '1.3', batter: 'C', bowler: 'B',
      runsScored: 0, eventType: 'dot', badgeLabel: '0', headline: '', description: '', timestamp: '', scoreAfter: '4/1',
    },
  ];
  assert.equal(filterCommentary(sample, 'all').length, 3);
  assert.equal(filterCommentary(sample, 'boundaries').length, 1);
  assert.equal(filterCommentary(sample, 'wickets').length, 1);
  assert.equal(filterCommentary(sample, 'dots').length, 1);
});

test('buildLeaderboard sorts by points desc then accuracy desc and handles ties', () => {
  const entries: LeaderboardEntry[] = [
    { userId: 'u1', name: 'A', favoriteTeam: 'IND', points: 1400, predictionsTotal: 10, predictionsWon: 5, accuracy: 0, streak: 1 },
    { userId: 'u2', name: 'B', favoriteTeam: 'AUS', points: 1800, predictionsTotal: 10, predictionsWon: 8, accuracy: 0, streak: 4 },
    { userId: 'u3', name: 'C', favoriteTeam: 'IND', points: 1800, predictionsTotal: 10, predictionsWon: 8, accuracy: 0, streak: 2 },
    { userId: 'u4', name: 'D', favoriteTeam: 'CSK', points: 1800, predictionsTotal: 10, predictionsWon: 6, accuracy: 0, streak: 3 },
  ];
  const ranked = buildLeaderboard(entries);
  assert.equal(ranked[0].userId, 'u2');
  assert.equal(ranked[0].rank, 1);
  assert.equal(ranked[1].userId, 'u3');
  assert.equal(ranked[1].rank, 1);
  assert.equal(ranked[2].userId, 'u4');
  assert.equal(ranked[2].rank, 3);
  assert.equal(ranked[3].userId, 'u1');
  assert.equal(ranked[3].rank, 4);
});
