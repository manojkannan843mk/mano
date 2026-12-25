import type { BallEvent, CricketMatch, Innings } from '../types/cricket';
import {
  calculateEconomy,
  calculateRequiredRunRate,
  calculateRunRate,
  calculateStrikeRate,
  formatOvers,
} from './cricket';

export interface CompletedInningsInfo {
  key: string;
  inningsIndex: number;
  teamCode: string;
  teamName: string;
  label: string;
  scoreLine: string;
  completed: boolean;
}

export function isInningsComplete(
  match: CricketMatch,
  innings: Innings,
  inningsIndex: number,
): boolean {
  if (match.status === 'completed') return true;
  if (inningsIndex < match.innings.length - 1) return true;
  if (innings.wickets >= 10) return true;
  if (innings.balls >= match.totalOvers * 6) return true;
  if (
    inningsIndex === 1 &&
    match.target !== null &&
    innings.runs >= match.target
  ) {
    return true;
  }
  return false;
}

export function getInningsOptions(match: CricketMatch): CompletedInningsInfo[] {
  return match.innings.map((inn, idx) => {
    const team = inn.teamCode === match.teamB.code ? match.teamB : match.teamA;
    const done = isInningsComplete(match, inn, idx);
    const ord = idx === 0 ? '1st Innings' : '2nd Innings';
    return {
      key: `${match.id}:inn${idx + 1}:${inn.teamCode}:${done ? 'final' : 'live'}`,
      inningsIndex: idx,
      teamCode: inn.teamCode,
      teamName: team.name,
      label: `${ord} (${inn.teamCode})`,
      scoreLine: `${inn.runs}/${inn.wickets} (${formatOvers(inn.balls)} ov)`,
      completed: done,
    };
  });
}

export function detectLatestCompletedInnings(
  match: CricketMatch,
): CompletedInningsInfo | null {
  const options = getInningsOptions(match);
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (options[i].completed) {
      return options[i];
    }
  }
  return null;
}

export function findTopScorerForInnings(innings: Innings): string {
  const played = innings.batting.filter((b) => b.runs > 0 || b.balls > 0);
  if (played.length === 0) return 'No batters have scored yet.';
  const maxRuns = Math.max(...played.map((b) => b.runs));
  const leaders = played.filter((b) => b.runs === maxRuns);
  return leaders
    .map(
      (b) =>
        `${b.name} (${innings.teamCode}) — ${b.runs} off ${b.balls} balls (SR ${calculateStrikeRate(b.runs, b.balls)}, ${b.fours}x4, ${b.sixes}x6${b.isNotOut ? ', not out' : ''})`,
    )
    .join('; ');
}

export function findBestBowlerForInnings(innings: Innings): string {
  const bowled = innings.bowling.filter((bw) => bw.balls > 0);
  if (bowled.length === 0) return 'No bowlers have bowled yet.';
  const sorted = bowled.slice().sort((a, b) => {
    if (b.wickets !== a.wickets) return b.wickets - a.wickets;
    const econA = Number(calculateEconomy(a.runs, a.balls));
    const econB = Number(calculateEconomy(b.runs, b.balls));
    if (econA !== econB) return econA - econB;
    return a.runs - b.runs;
  });
  const top = sorted[0];
  return `${top.name} — ${top.wickets}/${top.runs} in ${formatOvers(top.balls)} overs (Econ ${calculateEconomy(top.runs, top.balls)}, ${top.maidens} maidens)`;
}

export function buildVerifiedMatchFactSheet(
  match: CricketMatch,
  focusInningsIndex?: number,
): string {
  const lines: string[] = [
    `Match: ${match.teamA.name} (${match.teamA.code}) vs ${match.teamB.name} (${match.teamB.code})`,
    `Match ID: ${match.id} | Series: ${match.series} | ${match.matchNumber} | Format: ${match.format} (${match.totalOvers} overs per side)`,
    `Match Status: ${match.status.toUpperCase()} — ${match.statusNote}`,
    `Venue: ${match.venue.stadium}, ${match.venue.city}`,
    `Toss: ${match.venue.toss}`,
    `Pitch Report: ${match.venue.pitchReport}`,
    `Weather: ${match.venue.weather}`,
  ];

  if (match.target !== null) {
    lines.push(`Target Set: ${match.target} runs`);
  }

  if (match.playerOfMatch) {
    lines.push(`Player of the Match: ${match.playerOfMatch}`);
  }

  if (match.innings.length === 0) {
    lines.push('\nNo innings data recorded yet (match has not started).');
    return lines.join('\n');
  }

  const inningsList =
    typeof focusInningsIndex === 'number' && match.innings[focusInningsIndex]
      ? [{ inn: match.innings[focusInningsIndex], idx: focusInningsIndex }]
      : match.innings.map((inn, idx) => ({ inn, idx }));

  // Verified quick-facts block for the active or focused innings
  const activeEntry = inningsList[inningsList.length - 1];
  const activeInn = activeEntry.inn;
  const activeCrr = calculateRunRate(activeInn.runs, activeInn.balls);
  const activeBallsRem = Math.max(0, match.totalOvers * 6 - activeInn.balls);

  lines.push('\n--- VERIFIED QUICK FACTS (DO NOT ALTER OR RECALCULATE) ---');
  lines.push(
    `Current/Focused Innings: ${activeInn.teamCode} ${activeInn.runs}/${activeInn.wickets} in ${formatOvers(activeInn.balls)} overs (${isInningsComplete(match, activeInn, activeEntry.idx) ? 'COMPLETED' : 'IN PROGRESS'})`,
  );
  lines.push(`Current Run Rate (CRR): ${activeCrr.toFixed(2)}`);

  if (
    activeEntry.idx === 1 &&
    match.target !== null &&
    match.innings.length >= 2
  ) {
    const runsNeeded = Math.max(0, match.target - activeInn.runs);
    const rrr =
      activeBallsRem > 0
        ? calculateRequiredRunRate(match.target, activeInn.runs, activeBallsRem)
        : 0;
    if (runsNeeded === 0) {
      lines.push('Chase Status: Target already reached.');
    } else if (match.status === 'completed') {
      lines.push(`Chase Result: Fell short by ${runsNeeded} runs.`);
    } else {
      lines.push(
        `Runs Required: ${runsNeeded} runs from ${activeBallsRem} balls (Required Run Rate / RRR: ${rrr.toFixed(2)})`,
      );
    }
  } else {
    lines.push('Runs Required: Not applicable (1st innings / no chase target active).');
  }

  lines.push(`Top Scorer (${activeInn.teamCode}): ${findTopScorerForInnings(activeInn)}`);
  lines.push(`Best Bowler (vs ${activeInn.teamCode}): ${findBestBowlerForInnings(activeInn)}`);

  // Overall top scorer across all innings when both exist
  if (match.innings.length > 1 && typeof focusInningsIndex !== 'number') {
    const allBatters = match.innings.flatMap((inn) =>
      inn.batting
        .filter((b) => b.runs > 0 || b.balls > 0)
        .map((b) => ({ ...b, teamCode: inn.teamCode })),
    );
    if (allBatters.length > 0) {
      const maxRuns = Math.max(...allBatters.map((b) => b.runs));
      const overallLeaders = allBatters
        .filter((b) => b.runs === maxRuns)
        .map((b) => `${b.name} (${b.teamCode}) ${b.runs}(${b.balls})`)
        .join('; ');
      lines.push(`Overall Match Top Scorer: ${overallLeaders}`);
    }
  }

  for (const { inn, idx } of inningsList) {
    const crr = calculateRunRate(inn.runs, inn.balls);
    const totalExtras =
      inn.extras.wides + inn.extras.noBalls + inn.extras.byes + inn.extras.legByes;
    lines.push(
      `\n--- INNINGS ${idx + 1}: ${inn.teamCode} (${isInningsComplete(match, inn, idx) ? 'COMPLETED' : 'IN PROGRESS'}) ---`,
    );
    lines.push(`Total: ${inn.runs}/${inn.wickets} in ${formatOvers(inn.balls)} overs (CRR: ${crr.toFixed(2)})`);
    lines.push(
      `Extras: ${totalExtras} (wides ${inn.extras.wides}, no-balls ${inn.extras.noBalls}, byes ${inn.extras.byes}, leg-byes ${inn.extras.legByes})`,
    );
    lines.push(
      `Batting: ${inn.batting
        .map(
          (b) =>
            `${b.name}: ${b.runs}(${b.balls}) [4s:${b.fours}, 6s:${b.sixes}, SR:${calculateStrikeRate(b.runs, b.balls)}] - ${b.dismissal}${b.isOnStrike ? ' *ON STRIKE*' : ''}`,
        )
        .join('; ')}`,
    );
    lines.push(
      `Bowling: ${inn.bowling
        .map(
          (bw) =>
            `${bw.name}: ${bw.wickets}/${bw.runs} in ${formatOvers(bw.balls)} ov (${bw.maidens}M, Econ ${calculateEconomy(bw.runs, bw.balls)})`,
        )
        .join('; ')}`,
    );
    if (inn.fallOfWickets.length > 0) {
      lines.push(
        `Fall of Wickets: ${inn.fallOfWickets
          .map((f) => `${f.wicket}-${f.score} (${f.batter}, ${f.overs})`)
          .join(', ')}`,
      );
    }
    if (inn.overSummaries.length > 0) {
      lines.push(
        `Over-by-Over: ${inn.overSummaries
          .map((o) => `Ov ${o.overNumber} (${o.bowler}): ${o.runs}r/${o.wickets}w [${o.outcomes.join(' ')}]`)
          .join('; ')}`,
      );
    }
  }

  if (match.partnerships.length > 0) {
    lines.push(
      `\nPartnerships: ${match.partnerships
        .map(
          (p) =>
            `${p.wicketLabel}${p.isCurrent ? ' (current)' : ''}: ${p.batterA} (${p.batterARuns}/${p.batterABalls}b) & ${p.batterB} (${p.batterBRuns}/${p.batterBBalls}b) = ${p.totalRuns} off ${p.totalBalls} balls`,
        )
        .join('; ')}`,
    );
  }

  if (match.commentary.length > 0) {
    lines.push(
      `\nRecent Balls (latest first):\n${match.commentary
        .slice(0, 12)
        .map(
          (c) =>
            `${typeof c.seq === 'number' ? `#${c.seq} ` : ''}${c.overLabel} ${c.bowler} to ${c.batter} [${c.badgeLabel}]: ${c.headline} (${c.scoreAfter})`,
        )
        .join('\n')}`,
    );
  }

  return lines.join('\n');
}

export function buildBallFactSheet(match: CricketMatch, ball: BallEvent): string {
  const activeInn =
    match.innings.length > 0 ? match.innings[match.innings.length - 1] : null;
  const batterStats = activeInn?.batting.find((b) => b.name === ball.batter);
  const bowlerStats = activeInn?.bowling.find((bw) => bw.name === ball.bowler);

  const lines: string[] = [
    `Match: ${match.teamA.name} (${match.teamA.code}) vs ${match.teamB.name} (${match.teamB.code})`,
    `Venue: ${match.venue.stadium}, ${match.venue.city}`,
    `Delivery Sequence: ${typeof ball.seq === 'number' ? `#${ball.seq}` : 'latest'}`,
    `Over & Ball: ${ball.overLabel}`,
    `Bowler: ${ball.bowler}`,
    `Batter: ${ball.batter}`,
    `Event Type: ${ball.eventType.toUpperCase()} (badge: ${ball.badgeLabel}, runs on ball: ${ball.runsScored}, legal delivery: ${ball.isLegal === false ? 'NO (extra)' : 'YES'})`,
    `Score After Ball: ${ball.scoreAfter}${ball.oversAfter ? ` (${ball.oversAfter} ov)` : ''}`,
    `Recorded Event Headline: ${ball.headline}`,
    `Recorded Event Note: ${ball.description}`,
  ];

  if (typeof ball.crrAfter === 'number') {
    lines.push(`CRR After Ball: ${ball.crrAfter.toFixed(2)}`);
  }
  if (typeof ball.rrrAfter === 'number') {
    lines.push(`RRR After Ball: ${ball.rrrAfter.toFixed(2)}`);
  }
  if (match.statusNote) {
    lines.push(`Match Situation: ${match.statusNote}`);
  }
  if (batterStats) {
    lines.push(
      `Batter Current Match Line: ${batterStats.name} ${batterStats.runs}(${batterStats.balls}) [${batterStats.fours}x4, ${batterStats.sixes}x6] (${batterStats.dismissal})`,
    );
  }
  if (bowlerStats) {
    lines.push(
      `Bowler Current Match Line: ${bowlerStats.name} ${bowlerStats.wickets}/${bowlerStats.runs} in ${formatOvers(bowlerStats.balls)} ov`,
    );
  }

  return lines.join('\n');
}

export function sanitizeUserQuestion(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Ask a question between 2 and 500 characters.' };
  }
  // Remove ASCII control characters except standard spaces/newlines
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (cleaned.length < 2) {
    return { ok: false, error: 'Please enter a question of at least 2 characters.' };
  }
  if (cleaned.length > 500) {
    return { ok: false, error: 'Please keep your question under 500 characters.' };
  }
  return { ok: true, value: cleaned };
}

export function sanitizeAiText(raw: string, maxLen = 2400): string {
  const stripped = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .trim();
  if (stripped.length <= maxLen) return stripped;
  return `${stripped.slice(0, maxLen - 1).trimEnd()}…`;
}

export function normalizeHighlights(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const cleaned = items
    .filter((item): item is string => typeof item === 'string')
    .map((item) => sanitizeAiText(item, 280))
    .filter((item) => item.length > 0);
  return cleaned.slice(0, 3);
}
