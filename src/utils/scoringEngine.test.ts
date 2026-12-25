import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_SCRIPTED_DELIVERIES,
  applyDeliveryToMatch,
  createInitialDemoMatch,
  getScriptedDelivery,
  verifyInningsIntegrity,
} from './scoringEngine.ts';
import { calculateRunRate, formatOvers } from './cricket.ts';

test('demo match starts cleanly with ID demo and consistent 1st innings totals', () => {
  const demo = createInitialDemoMatch();
  assert.equal(demo.id, 'demo');
  assert.equal(demo.status, 'live');
  assert.equal(demo.innings.length, 2);
  const first = demo.innings[0];
  const firstBatRuns = first.batting.reduce((s, b) => s + b.runs, 0);
  const firstExtras = first.extras.wides + first.extras.noBalls + first.extras.byes + first.extras.legByes;
  assert.equal(firstBatRuns + firstExtras, first.runs);
  assert.equal(first.fallOfWickets.length, first.wickets);
  assert.equal(demo.target, first.runs + 1);
  assert.deepEqual(verifyInningsIntegrity(demo), { valid: true, errors: [] });
});

test('all scripted deliveries preserve every cricket math invariant and monotonic sequence numbers', () => {
  let match = createInitialDemoMatch();
  let lastSeq = 0;

  for (let i = 1; i <= DEMO_SCRIPTED_DELIVERIES.length; i += 1) {
    if (match.status !== 'live') break;
    const delivery = getScriptedDelivery(i);
    const { match: next, frame } = applyDeliveryToMatch(match, delivery, i, `20:00:${String(i).padStart(2, '0')} IST`);
    match = next;

    assert.equal(frame.seq, lastSeq + 1);
    lastSeq = frame.seq;

    const inn = match.innings[match.innings.length - 1];
    assert.equal(frame.runsAfter, inn.runs);
    assert.equal(frame.wicketsAfter, inn.wickets);
    assert.equal(frame.ballsAfter, inn.balls);
    assert.equal(frame.oversAfter, formatOvers(inn.balls));
    assert.equal(frame.crrAfter, calculateRunRate(inn.runs, inn.balls));

    const check = verifyInningsIntegrity(match);
    assert.equal(check.valid, true, `Invariant broken at seq ${i}: ${check.errors.join('; ')}`);
  }
});

test('wide and no-ball deliveries do not advance legal ball count or overs', () => {
  let match = createInitialDemoMatch();
  // Seq 1: dot, 2: four, 3: 1, 4: wide
  for (let seq = 1; seq <= 3; seq += 1) {
    match = applyDeliveryToMatch(match, getScriptedDelivery(seq), seq).match;
  }
  const beforeWide = match.innings[1];
  assert.equal(beforeWide.balls, 3);
  assert.equal(beforeWide.runs, 5);

  const afterWideRes = applyDeliveryToMatch(match, getScriptedDelivery(4), 4);
  assert.equal(afterWideRes.frame.isLegal, false);
  assert.equal(afterWideRes.match.innings[1].balls, 3); // unchanged!
  assert.equal(afterWideRes.match.innings[1].runs, 6); // +1 wide extra
  assert.equal(afterWideRes.match.innings[1].extras.wides, 1);
  assert.equal(afterWideRes.frame.oversAfter, '0.3');

  // Test no-ball with 4 batter runs + 1 extra
  const nbRes = applyDeliveryToMatch(afterWideRes.match, {
    eventType: 'noball',
    batterRuns: 4,
    extraRuns: 1,
    badgeLabel: 'Nb+4',
    headline: 'NO-BALL + FOUR',
    description: 'Overstepped and driven to the fence.',
  }, 5);
  assert.equal(nbRes.frame.isLegal, false);
  assert.equal(nbRes.match.innings[1].balls, 3);
  assert.equal(nbRes.match.innings[1].runs, 11);
  assert.equal(nbRes.match.innings[1].extras.noBalls, 1);
  assert.deepEqual(verifyInningsIntegrity(nbRes.match), { valid: true, errors: [] });
});

test('maiden over increments bowler maidens count when 6 legal balls yield 0 runs', () => {
  let match = createInitialDemoMatch();
  for (let seq = 1; seq <= 6; seq += 1) {
    const res = applyDeliveryToMatch(match, {
      eventType: 'dot',
      batterRuns: 0,
      extraRuns: 0,
      badgeLabel: '0',
      headline: 'Dot ball',
      description: 'Blocked solidly.',
    }, seq);
    match = res.match;
  }
  const inn = match.innings[1];
  assert.equal(inn.balls, 6);
  assert.equal(formatOvers(inn.balls), '1.0');
  assert.equal(inn.runs, 0);
  assert.equal(inn.bowling[0].maidens, 1);
  assert.equal(inn.bowling[1].isCurrent, true); // rotated to second bowler
  assert.deepEqual(verifyInningsIntegrity(match), { valid: true, errors: [] });
});
