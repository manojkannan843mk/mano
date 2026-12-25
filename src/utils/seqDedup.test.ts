import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBallsDescending } from './seqDedup.ts';
import type { BallEvent } from '../types/cricket.ts';

function makeBall(seq: number): BallEvent {
  return {
    id: `demo_seq_${seq}`,
    seq,
    over: Math.floor((seq - 1) / 6),
    ballInOver: ((seq - 1) % 6) + 1,
    overLabel: `${Math.floor((seq - 1) / 6)}.${((seq - 1) % 6) + 1}`,
    batter: 'Virat Kohli',
    bowler: 'Mitchell Starc',
    runsScored: seq % 2 === 0 ? 4 : 1,
    eventType: seq % 2 === 0 ? 'four' : 'run',
    badgeLabel: seq % 2 === 0 ? '4' : '1',
    headline: `Ball #${seq}`,
    description: `Commentary for #${seq}`,
    timestamp: '20:00:00 IST',
    scoreAfter: `${seq}/0`,
  };
}

test('mergeBallsDescending strictly discards duplicate sequence numbers during reconnect overlap', () => {
  const seen = new Set<number>();
  const initial = mergeBallsDescending([], [makeBall(1), makeBall(2), makeBall(3)], seen);
  assert.equal(initial.items.length, 3);
  assert.equal(initial.highestSeq, 3);
  assert.equal(initial.duplicatesSkipped, 0);

  // Reconnect replay overlaps seq 2 and 3, adds 4 and 5 out of order
  const replay = mergeBallsDescending(
    initial.items,
    [makeBall(5), makeBall(2), makeBall(4), makeBall(3), makeBall(4)],
    seen,
  );
  assert.equal(replay.duplicatesSkipped, 3);
  assert.deepEqual(
    replay.added.map((b) => b.seq),
    [4, 5],
  );
  assert.deepEqual(
    replay.items.map((b) => b.seq),
    [5, 4, 3, 2, 1],
  );
  assert.equal(replay.highestSeq, 5);
});
