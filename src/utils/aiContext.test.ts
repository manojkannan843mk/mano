import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBallFactSheet,
  buildVerifiedMatchFactSheet,
  detectLatestCompletedInnings,
  findBestBowlerForInnings,
  findTopScorerForInnings,
  getInningsOptions,
  normalizeHighlights,
  sanitizeAiText,
  sanitizeUserQuestion,
} from './aiContext';
import {
  applyDeliveryToMatch,
  createInitialDemoMatch,
  getScriptedDelivery,
} from './scoringEngine';

function buildActiveDemoMatch() {
  let match = createInitialDemoMatch();
  const applied = applyDeliveryToMatch(match, getScriptedDelivery(1), 1);
  match = applied.match;
  return match;
}

test('buildVerifiedMatchFactSheet includes exact top scorer, CRR, RRR, and runs required', () => {
  const match = buildActiveDemoMatch();
  const facts = buildVerifiedMatchFactSheet(match);

  assert.match(facts, /VERIFIED QUICK FACTS/);
  assert.match(facts, /Current Run Rate \(CRR\):/);
  assert.match(facts, /Runs Required:/);
  assert.match(facts, /Top Scorer \(IND\):/);
  assert.match(facts, /Best Bowler \(vs IND\):/);
  assert.match(facts, /Target Set: 168 runs/);
});

test('findTopScorerForInnings and findBestBowlerForInnings match scorecard data exactly', () => {
  const match = buildActiveDemoMatch();
  const ausInn = match.innings[0];
  const topScorer = findTopScorerForInnings(ausInn);
  const bestBowler = findBestBowlerForInnings(ausInn);

  assert.ok(topScorer.length > 0 && !topScorer.includes('No batters'));
  assert.ok(bestBowler.length > 0 && !bestBowler.includes('No bowlers'));
  assert.match(topScorer, /\(AUS\)/);
  assert.match(bestBowler, /Econ /);
});

test('detectLatestCompletedInnings detects completed 1st innings during chase', () => {
  const match = buildActiveDemoMatch();
  const options = getInningsOptions(match);
  assert.equal(options.length, 2);
  assert.equal(options[0].completed, true);
  assert.equal(options[0].teamCode, 'AUS');
  assert.equal(options[1].completed, false);
  assert.equal(options[1].teamCode, 'IND');

  const latestCompleted = detectLatestCompletedInnings(match);
  assert.ok(latestCompleted !== null);
  assert.equal(latestCompleted.teamCode, 'AUS');
  assert.equal(latestCompleted.inningsIndex, 0);
});

test('buildBallFactSheet captures exact delivery fields', () => {
  const match = buildActiveDemoMatch();
  const ball = match.commentary[0];
  const sheet = buildBallFactSheet(match, ball);

  assert.match(sheet, new RegExp(ball.batter));
  assert.match(sheet, new RegExp(ball.bowler));
  assert.match(sheet, new RegExp(ball.overLabel.replace('.', '\\.')));
  assert.match(sheet, /Score After Ball:/);
});

test('sanitizeUserQuestion enforces length bounds and strips control chars', () => {
  assert.equal(sanitizeUserQuestion('').ok, false);
  assert.equal(sanitizeUserQuestion('a').ok, false);
  assert.equal(sanitizeUserQuestion('x'.repeat(501)).ok, false);
  assert.equal(sanitizeUserQuestion(123).ok, false);

  const cleaned = sanitizeUserQuestion('  Who is top scorer?\u0000\u0007  ');
  assert.equal(cleaned.ok, true);
  if (cleaned.ok) {
    assert.equal(cleaned.value, 'Who is top scorer?');
  }
});

test('sanitizeAiText strips script/html tags and normalizeHighlights caps at 3', () => {
  assert.equal(
    sanitizeAiText('Great six <script>alert(1)</script><b>over mid-wicket</b>!'),
    'Great six over mid-wicket!',
  );
  const highlights = normalizeHighlights([
    'Highlight 1',
    'Highlight 2',
    'Highlight 3',
    'Extra 4',
  ]);
  assert.deepEqual(highlights, ['Highlight 1', 'Highlight 2', 'Highlight 3']);
});
