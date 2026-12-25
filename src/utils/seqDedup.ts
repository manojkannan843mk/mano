import type { BallEvent } from '../types/cricket';

export interface MergeResult<T extends BallEvent> {
  items: T[];
  added: T[];
  duplicatesSkipped: number;
  highestSeq: number;
}

/**
 * Idempotently merges incoming ball deliveries into an existing collection.
 * - Drops any ball whose sequence number (or id) has already been seen.
 * - Returns newly accepted balls strictly ordered ascending by `seq`.
 * - Returns the combined list sorted descending by `seq` (ready for commentary feeds).
 */
export function mergeBallsDescending<T extends BallEvent>(
  existing: T[],
  incoming: T[],
  seenSeqs: Set<number>,
): MergeResult<T> {
  const byKey = new Map<string, T>();
  let highestSeq = 0;

  for (const b of existing) {
    const key = typeof b.seq === 'number' ? `seq:${b.seq}` : `id:${b.id}`;
    byKey.set(key, b);
    if (typeof b.seq === 'number') {
      seenSeqs.add(b.seq);
      if (b.seq > highestSeq) highestSeq = b.seq;
    }
  }

  const added: T[] = [];
  let duplicatesSkipped = 0;

  // Sort incoming ascending so sequential application is always deterministic
  const orderedIncoming = incoming.slice().sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

  for (const b of orderedIncoming) {
    if (typeof b.seq === 'number') {
      if (seenSeqs.has(b.seq)) {
        duplicatesSkipped += 1;
        continue;
      }
      seenSeqs.add(b.seq);
      byKey.set(`seq:${b.seq}`, b);
      added.push(b);
      if (b.seq > highestSeq) highestSeq = b.seq;
    } else {
      const key = `id:${b.id}`;
      if (byKey.has(key)) {
        duplicatesSkipped += 1;
        continue;
      }
      byKey.set(key, b);
      added.push(b);
    }
  }

  const items = Array.from(byKey.values()).sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0));
  return { items, added, duplicatesSkipped, highestSeq };
}
