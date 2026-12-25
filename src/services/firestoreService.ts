import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  buildLeaderboard,
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  resolvePredictionOutcome,
} from '../utils/cricket';
import type {
  BallEvent,
  BallEventType,
  ChatMessage,
  CricketMatch,
  LeaderboardEntry,
  MatchStatus,
  PredictionMarket,
  PredictionOption,
  PredictionRecord,
  UserProfile,
} from '../types/cricket';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'spogebob2004@gmail.com';

const TEAM_CODE_RE = /^[A-Z0-9]+$/;

function safeTeamCode(input?: string): string {
  const cleaned = (input ?? 'IND').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  if (cleaned.length >= 2 && TEAM_CODE_RE.test(cleaned)) return cleaned;
  return 'IND';
}

function safeDisplayName(input?: string | null): string {
  const trimmed = (input ?? '').trim().slice(0, 60);
  return trimmed.length >= 2 ? trimmed : 'Cricket Fan';
}

function safeUrl(input?: string | null): string | undefined {
  if (!input) return undefined;
  const trimmed = input.trim();
  if (trimmed.length > 0 && trimmed.length <= 500 && (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/'))) {
    return trimmed;
  }
  return undefined;
}

export function currentIstLabel(): string {
  return (
    new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }) + ' IST'
  );
}

// --- Auth & User Profile Sync (PII isolated in /users, standings in /leaderboard) ---
export async function syncFirebaseUserProfile(
  fbUser: FirebaseUser,
  options?: { displayName?: string; favoriteTeam?: string },
): Promise<UserProfile> {
  const uid = fbUser.uid;
  const userRef = doc(db, 'users', uid);
  const lbRef = doc(db, 'leaderboard', uid);
  const adminRef = doc(db, 'admins', uid);

  let isAdmin =
    fbUser.emailVerified &&
    (fbUser.email ?? '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

  try {
    const adminSnap = await getDoc(adminRef);
    if (adminSnap.exists()) {
      isAdmin = true;
    }
  } catch {
    // Non-admins can still read their own /admins/{uid}; ignore if absent/denied
  }

  let existingUser: Record<string, unknown> | null = null;
  try {
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      existingUser = userSnap.data() as Record<string, unknown>;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  const displayName = safeDisplayName(
    options?.displayName ??
      (typeof existingUser?.displayName === 'string' ? existingUser.displayName : null) ??
      fbUser.displayName ??
      fbUser.email?.split('@')[0],
  );
  const favoriteTeam = safeTeamCode(
    options?.favoriteTeam ??
      (typeof existingUser?.favoriteTeam === 'string' ? existingUser.favoriteTeam : 'IND'),
  );
  const avatarUrl = safeUrl(fbUser.photoURL ?? (typeof existingUser?.avatarUrl === 'string' ? existingUser.avatarUrl : undefined));
  const resolvedRole: 'fan' | 'admin' =
    isAdmin || existingUser?.role === 'admin' ? 'admin' : 'fan';

  // Only write profile & leaderboard docs when user's email is verified (required by firestore.rules)
  if (fbUser.emailVerified && fbUser.email) {
    if (!existingUser) {
      const profilePayload: Record<string, unknown> = {
        uid,
        email: fbUser.email.slice(0, 200),
        displayName,
        favoriteTeam,
        role: isAdmin ? 'admin' : 'fan',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (avatarUrl) profilePayload.avatarUrl = avatarUrl;

      try {
        await setDoc(userRef, profilePayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
      }
    } else if (options?.displayName || options?.favoriteTeam) {
      const patch: Record<string, unknown> = {
        displayName,
        favoriteTeam,
        updatedAt: serverTimestamp(),
      };
      if (avatarUrl) patch.avatarUrl = avatarUrl;
      try {
        await updateDoc(userRef, patch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      }
    }

    // Ensure non-PII public leaderboard entry exists
    try {
      const lbSnap = await getDoc(lbRef);
      if (!lbSnap.exists()) {
        const lbPayload: Record<string, unknown> = {
          userId: uid,
          name: displayName,
          favoriteTeam,
          points: 1000,
          predictionsTotal: 0,
          predictionsWon: 0,
          accuracy: 0,
          streak: 0,
          updatedAt: serverTimestamp(),
        };
        if (avatarUrl) lbPayload.avatarUrl = avatarUrl;
        await setDoc(lbRef, lbPayload);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `leaderboard/${uid}`);
    }
  }

  let points = 1000;
  let predictionsTotal = 0;
  let predictionsWon = 0;
  let streak = 0;

  try {
    const lbSnap = await getDoc(lbRef);
    if (lbSnap.exists()) {
      const d = lbSnap.data();
      points = Number(d.points ?? 1000);
      predictionsTotal = Number(d.predictionsTotal ?? 0);
      predictionsWon = Number(d.predictionsWon ?? 0);
      streak = Number(d.streak ?? 0);
    }
  } catch {
    // fallback defaults
  }

  return {
    id: uid,
    name: displayName,
    email: fbUser.email ?? '',
    favoriteTeam,
    role: resolvedRole,
    emailVerified: fbUser.emailVerified,
    points,
    predictionsTotal,
    predictionsWon,
    streak,
    avatarUrl,
  };
}

// --- Real-Time Subscriptions ---
export function subscribeMatches(
  onData: (matches: CricketMatch[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'matches';
  const q = query(
    collection(db, path),
    where('status', 'in', ['live', 'upcoming', 'completed']),
    limit(25),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: CricketMatch[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          series: String(data.series ?? ''),
          matchNumber: String(data.matchNumber ?? ''),
          format: (data.format as CricketMatch['format']) ?? 'T20I',
          status: (data.status as MatchStatus) ?? 'upcoming',
          statusNote: String(data.statusNote ?? ''),
          startTime: String(data.startTime ?? ''),
          totalOvers: Number(data.totalOvers ?? 20),
          target: typeof data.target === 'number' ? data.target : null,
          bannerUrl: String(data.bannerUrl ?? ''),
          teamA: data.teamA,
          teamB: data.teamB,
          innings: Array.isArray(data.innings) ? data.innings : [],
          commentary: [],
          partnerships: Array.isArray(data.partnerships) ? data.partnerships : [],
          venue: data.venue,
          playingXI: data.playingXI ?? { teamA: [], teamB: [] },
          playerOfMatch: typeof data.playerOfMatch === 'string' ? data.playerOfMatch : undefined,
        };
      });
      const orderRank: Record<MatchStatus, number> = { live: 0, upcoming: 1, completed: 2 };
      rows.sort((a, b) => orderRank[a.status] - orderRank[b.status]);
      onData(rows);
    },
    (error) => {
      console.error('Match subscription error:', error);
      onError?.(error);
    },
  );
}

export function subscribeBalls(
  matchId: string,
  onData: (balls: BallEvent[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `matches/${matchId}/balls`;
  const q = query(
    collection(db, 'matches', matchId, 'balls'),
    where('seq', '>=', 0),
    orderBy('seq', 'desc'),
    limit(40),
  );
  return onSnapshot(
    q,
    (snap) => {
      const balls: BallEvent[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          over: Number(data.over ?? 0),
          ballInOver: Number(data.ballInOver ?? 0),
          overLabel: String(data.overLabel ?? '0.0'),
          batter: String(data.batter ?? ''),
          bowler: String(data.bowler ?? ''),
          runsScored: Number(data.runsScored ?? 0),
          eventType: (data.eventType as BallEventType) ?? 'run',
          badgeLabel: String(data.badgeLabel ?? '0'),
          headline: String(data.headline ?? ''),
          description: String(data.description ?? ''),
          timestamp: String(data.timestamp ?? ''),
          scoreAfter: String(data.scoreAfter ?? '0/0'),
        };
      });
      onData(balls);
    },
    (error) => {
      console.error(`Balls subscription error (${path}):`, error);
      onError?.(error);
    },
  );
}

export function subscribeChatMessages(
  matchId: string,
  onData: (messages: ChatMessage[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `matches/${matchId}/messages`;
  const q = query(
    collection(db, 'matches', matchId, 'messages'),
    where('matchId', '==', matchId),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => {
      const msgs = snap.docs.map((d) => {
        const data = d.data();
        const createdMillis =
          data.createdAt && typeof data.createdAt.toMillis === 'function'
            ? data.createdAt.toMillis()
            : 0;
        return {
          id: d.id,
          matchId: String(data.matchId ?? matchId),
          userId: String(data.userId ?? ''),
          userName: String(data.userName ?? 'Fan'),
          avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : undefined,
          teamSupport: String(data.teamSupport ?? 'IND'),
          text: String(data.text ?? ''),
          timestamp: String(data.timestamp ?? ''),
          likes: Number(data.likes ?? 0),
          _createdMillis: createdMillis,
        };
      });
      msgs.sort((a, b) => a._createdMillis - b._createdMillis);
      onData(msgs.map(({ _createdMillis: _, ...rest }) => rest));
    },
    (error) => {
      console.error(`Chat subscription error (${path}):`, error);
      onError?.(error);
    },
  );
}

export function subscribeLeaderboard(
  onData: (entries: LeaderboardEntry[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'leaderboard';
  const q = query(
    collection(db, path),
    where('points', '>=', 0),
    orderBy('points', 'desc'),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const entries: LeaderboardEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          userId: String(data.userId ?? d.id),
          name: String(data.name ?? 'Fan'),
          favoriteTeam: String(data.favoriteTeam ?? 'IND'),
          points: Number(data.points ?? 0),
          predictionsTotal: Number(data.predictionsTotal ?? 0),
          predictionsWon: Number(data.predictionsWon ?? 0),
          accuracy: Number(data.accuracy ?? 0),
          streak: Number(data.streak ?? 0),
          avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : undefined,
        };
      });
      onData(buildLeaderboard(entries));
    },
    (error) => {
      console.error('Leaderboard subscription error:', error);
      onError?.(error);
    },
  );
}

export function subscribePredictions(
  user: UserProfile,
  onData: (records: PredictionRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const col = collection(db, 'predictions');
  const q =
    user.role === 'admin'
      ? query(col, limit(60))
      : query(col, where('userId', '==', user.id), limit(40));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const data = d.data();
        const createdMillis =
          data.createdAt && typeof data.createdAt.toMillis === 'function'
            ? data.createdAt.toMillis()
            : 0;
        return {
          id: d.id,
          userId: String(data.userId ?? ''),
          userName: String(data.userName ?? 'Fan'),
          matchId: String(data.matchId ?? ''),
          matchLabel: String(data.matchLabel ?? ''),
          market: (data.market as PredictionMarket) ?? 'next_ball',
          pickId: String(data.pickId ?? ''),
          pickLabel: String(data.pickLabel ?? ''),
          stakePoints: Number(data.stakePoints ?? 0),
          multiplier: Number(data.multiplier ?? 1),
          potentialPoints: Number(data.potentialPoints ?? 0),
          awardedPoints: Number(data.awardedPoints ?? 0),
          targetRef: String(data.targetRef ?? ''),
          status: (data.status as PredictionRecord['status']) ?? 'pending',
          createdAt: createdMillis
            ? new Date(createdMillis).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
                timeZone: 'Asia/Kolkata',
              }) + ' IST'
            : 'Just now',
          resolvedAt: typeof data.resolvedAt === 'string' ? data.resolvedAt : undefined,
          resolutionNote: typeof data.resolutionNote === 'string' ? data.resolutionNote : undefined,
          _millis: createdMillis,
        };
      });
      rows.sort((a, b) => b._millis - a._millis);
      onData(rows.map(({ _millis: _, ...rest }) => rest));
    },
    (error) => {
      console.error('Predictions subscription error:', error);
      onError?.(error);
    },
  );
}

// --- Fan Write Operations ---
export async function sendChatMessage(
  matchId: string,
  user: UserProfile,
  rawText: string,
): Promise<void> {
  const text = rawText.trim().slice(0, 280);
  if (text.length < 2) {
    throw new Error('Message must be at least 2 characters.');
  }
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `matches/${matchId}/messages/${msgId}`;
  const payload: Record<string, unknown> = {
    id: msgId,
    matchId,
    userId: user.id,
    userName: safeDisplayName(user.name),
    teamSupport: safeTeamCode(user.favoriteTeam),
    text,
    timestamp: currentIstLabel(),
    likes: 0,
    createdAt: serverTimestamp(),
  };
  const safeAvatar = safeUrl(user.avatarUrl);
  if (safeAvatar) payload.avatarUrl = safeAvatar;

  try {
    await setDoc(doc(db, 'matches', matchId, 'messages', msgId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function likeChatMessage(matchId: string, messageId: string): Promise<void> {
  const path = `matches/${matchId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'matches', matchId, 'messages', messageId), {
      likes: increment(1),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteChatMessage(matchId: string, messageId: string): Promise<void> {
  const path = `matches/${matchId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'matches', matchId, 'messages', messageId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Atomic batch: create prediction + deduct exact stakePoints from /leaderboard/{uid}
export async function placePredictionAtomic(
  user: UserProfile,
  match: CricketMatch,
  market: PredictionMarket,
  option: PredictionOption,
  stakePoints: number,
): Promise<void> {
  const stake = Math.floor(stakePoints);
  if (stake < 25 || stake > 500) {
    throw new Error('Stake must be between 25 and 500 points.');
  }
  if (user.points < stake) {
    throw new Error('Insufficient prediction points balance.');
  }

  const predId = `pred_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const inn = match.innings[match.innings.length - 1];
  const overNum = Math.floor((inn?.balls ?? 0) / 6);
  const nextBall = ((inn?.balls ?? 0) % 6) + 1;
  const targetRef =
    market === 'next_ball' ? `Over ${overNum}.${nextBall}` : `Over ${overNum + 1}`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'predictions', predId), {
    userId: user.id,
    userName: safeDisplayName(user.name),
    matchId: match.id,
    matchLabel: `${match.teamB.shortName} vs ${match.teamA.shortName}`.slice(0, 40),
    market,
    pickId: option.id.slice(0, 40),
    pickLabel: option.label.slice(0, 60),
    stakePoints: stake,
    multiplier: option.multiplier,
    potentialPoints: Math.round(stake * option.multiplier),
    awardedPoints: 0,
    targetRef,
    status: 'pending',
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'leaderboard', user.id), {
    points: increment(-stake),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `predictions/${predId}`);
  }
}

// --- ADMIN-ONLY OPERATIONS (Strictly enforced by firestore.rules isAdmin()) ---
export async function seedMatchesToFirestore(sampleMatches: CricketMatch[]): Promise<number> {
  const batch = writeBatch(db);
  let count = 0;

  for (const m of sampleMatches.slice(0, 4)) {
    const matchRef = doc(db, 'matches', m.id);
    const payload: Record<string, unknown> = {
      id: m.id,
      series: m.series.slice(0, 120),
      matchNumber: m.matchNumber.slice(0, 40),
      format: m.format,
      status: m.status,
      statusNote: m.statusNote.slice(0, 200),
      startTime: m.startTime.slice(0, 60),
      totalOvers: m.totalOvers,
      bannerUrl: m.bannerUrl.slice(0, 500),
      teamA: m.teamA,
      teamB: m.teamB,
      innings: m.innings,
      partnerships: m.partnerships,
      venue: m.venue,
      playingXI: m.playingXI,
      updatedAt: serverTimestamp(),
    };
    if (m.target !== null) payload.target = m.target;
    if (m.playerOfMatch) payload.playerOfMatch = m.playerOfMatch.slice(0, 100);
    batch.set(matchRef, payload);
    count += 1;
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'matches');
  }

  // Seed ball-by-ball commentary docs for each match (small batches)
  for (const m of sampleMatches.slice(0, 4)) {
    if (m.commentary.length === 0) continue;
    const ballBatch = writeBatch(db);
    const ordered = m.commentary.slice().reverse();
    ordered.forEach((b, idx) => {
      const ballId = b.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      ballBatch.set(doc(db, 'matches', m.id, 'balls', ballId), {
        id: ballId,
        over: b.over,
        ballInOver: b.ballInOver,
        overLabel: b.overLabel.slice(0, 16),
        batter: b.batter.slice(0, 80),
        bowler: b.bowler.slice(0, 80),
        runsScored: b.runsScored,
        eventType: b.eventType,
        badgeLabel: b.badgeLabel.slice(0, 8),
        headline: b.headline.slice(0, 180),
        description: b.description.slice(0, 600),
        timestamp: b.timestamp.slice(0, 32),
        scoreAfter: b.scoreAfter.slice(0, 24),
        seq: idx + 1,
        createdAt: serverTimestamp(),
      });
    });
    try {
      await ballBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `matches/${m.id}/balls`);
    }
  }

  return count;
}

export async function adminCreateMatch(input: {
  series: string;
  matchNumber: string;
  format: 'T20I' | 'T20' | 'ODI';
  status: MatchStatus;
  totalOvers: number;
  teamAName: string;
  teamACode: string;
  teamBName: string;
  teamBCode: string;
  stadium: string;
  city: string;
  startTime: string;
}): Promise<string> {
  const codeA = safeTeamCode(input.teamACode);
  const codeB = safeTeamCode(input.teamBCode);
  const matchId = `${codeB.toLowerCase()}-${codeA.toLowerCase()}-${Date.now().toString(36)}`;
  const payload: Record<string, unknown> = {
    id: matchId,
    series: input.series.trim().slice(0, 120),
    matchNumber: input.matchNumber.trim().slice(0, 40),
    format: input.format,
    status: input.status,
    statusNote:
      input.status === 'live'
        ? `${input.teamBName} batting · Live`
        : `Starts ${input.startTime.trim()}`,
    startTime: input.startTime.trim().slice(0, 60),
    totalOvers: Math.max(1, Math.min(50, Number(input.totalOvers) || 20)),
    bannerUrl: '/src/assets/images/match_banner_wankhede_1798126658550.jpg',
    teamA: {
      code: codeA,
      name: input.teamAName.trim().slice(0, 50),
      shortName: codeA,
      primaryColor: '#EAB308',
      accentColor: '#FDE047',
      captain: `${codeA} Captain`,
    },
    teamB: {
      code: codeB,
      name: input.teamBName.trim().slice(0, 50),
      shortName: codeB,
      primaryColor: '#2563EB',
      accentColor: '#38BDF8',
      captain: `${codeB} Captain`,
    },
    innings:
      input.status === 'live'
        ? [
            {
              teamCode: codeB,
              runs: 0,
              wickets: 0,
              balls: 0,
              extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
              batting: [
                {
                  id: `${matchId}_bat1`,
                  name: `${codeB} Opener 1`,
                  role: 'Opener',
                  runs: 0,
                  balls: 0,
                  fours: 0,
                  sixes: 0,
                  dismissal: 'batting',
                  isNotOut: true,
                  isOnStrike: true,
                },
                {
                  id: `${matchId}_bat2`,
                  name: `${codeB} Opener 2`,
                  role: 'Opener',
                  runs: 0,
                  balls: 0,
                  fours: 0,
                  sixes: 0,
                  dismissal: 'batting',
                  isNotOut: true,
                  isOnStrike: false,
                },
              ],
              bowling: [
                {
                  id: `${matchId}_bowl1`,
                  name: `${codeA} Opening Bowler`,
                  style: 'Fast',
                  balls: 0,
                  maidens: 0,
                  runs: 0,
                  wickets: 0,
                  isCurrent: true,
                },
              ],
              fallOfWickets: [],
              overSummaries: [],
            },
          ]
        : [],
    partnerships: [],
    venue: {
      stadium: input.stadium.trim().slice(0, 80),
      city: input.city.trim().slice(0, 80),
      capacity: '35,000',
      pitchReport: 'Balanced surface offering true bounce and crisp outfield value.',
      weather: '26°C · Clear evening',
      toss: 'To be updated at the ground',
      umpires: 'Match Official Panel',
      avgFirstInnings: input.format === 'ODI' ? 275 : 172,
    },
    playingXI: { teamA: [], teamB: [] },
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'matches', matchId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `matches/${matchId}`);
  }
  return matchId;
}

export async function adminUpdateMatchStatus(
  matchId: string,
  status: MatchStatus,
  statusNote: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'matches', matchId), {
      status,
      statusNote: statusNote.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function adminRecordBallAndSettle(
  match: CricketMatch,
  delivery: {
    runsScored: number;
    eventType: BallEventType;
    badgeLabel: string;
    headline: string;
    description: string;
  },
): Promise<{ resolvedCount: number; wonCount: number; overLabel: string }> {
  if (match.status !== 'live' || match.innings.length === 0) {
    throw new Error('Only live matches with an active innings can record deliveries.');
  }

  const inningsClone = structuredClone(match.innings);
  const partnershipsClone = structuredClone(match.partnerships);
  const inn = inningsClone[inningsClone.length - 1];

  const completedOversBefore = Math.floor(inn.balls / 6);
  const ballInOverAfter = (inn.balls % 6) + 1;
  const overLabel = `${completedOversBefore}.${ballInOverAfter}`;
  const isLegal = delivery.eventType !== 'wide' && delivery.eventType !== 'noball';

  const striker = inn.batting.find((b) => b.isNotOut && b.isOnStrike) ?? inn.batting.find((b) => b.isNotOut);
  const nonStriker = inn.batting.find((b) => b.isNotOut && b !== striker);
  const currentBowler = inn.bowling.find((bw) => bw.isCurrent) ?? inn.bowling[inn.bowling.length - 1];

  if (isLegal) inn.balls += 1;
  inn.runs += delivery.runsScored;
  if (delivery.eventType === 'wide') inn.extras.wides += 1;
  if (delivery.eventType === 'noball') inn.extras.noBalls += 1;
  if (delivery.eventType === 'wicket') inn.wickets = Math.min(10, inn.wickets + 1);

  if (striker) {
    if (isLegal) striker.balls += 1;
    striker.runs += delivery.runsScored;
    if (delivery.eventType === 'four') striker.fours += 1;
    if (delivery.eventType === 'six') striker.sixes += 1;
    if (delivery.eventType === 'wicket') {
      striker.isNotOut = false;
      striker.isOnStrike = false;
      striker.dismissal = `c deep b ${currentBowler?.name.split(' ')[0] ?? 'bowler'}`;
      inn.fallOfWickets.push({
        wicket: inn.wickets,
        score: inn.runs,
        overs: formatOvers(inn.balls),
        batter: striker.name,
      });
      if (inn.wickets < 10) {
        inn.batting.push({
          id: `bat_${Date.now().toString(36)}`,
          name: `New Batter #${inn.batting.length + 1}`,
          role: 'Finisher',
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          dismissal: 'batting',
          isNotOut: true,
          isOnStrike: true,
        });
      }
    } else if (delivery.runsScored % 2 === 1 && nonStriker) {
      striker.isOnStrike = false;
      nonStriker.isOnStrike = true;
    }
  }

  if (currentBowler) {
    if (isLegal) currentBowler.balls += 1;
    currentBowler.runs += delivery.runsScored;
    if (delivery.eventType === 'wicket') currentBowler.wickets += 1;
  }

  const targetOverNum = completedOversBefore + 1;
  let overObj = inn.overSummaries.find((o) => o.overNumber === targetOverNum);
  if (!overObj) {
    overObj = {
      overNumber: targetOverNum,
      runs: 0,
      wickets: 0,
      bowler: currentBowler?.name.split(' ')[0] ?? 'Bowler',
      outcomes: [],
    };
    inn.overSummaries.push(overObj);
  }
  overObj.runs += delivery.runsScored;
  if (delivery.eventType === 'wicket') overObj.wickets += 1;
  overObj.outcomes.push(delivery.badgeLabel);

  const overCompleted = isLegal && ballInOverAfter === 6;
  if (overCompleted && striker && nonStriker && striker.isNotOut) {
    const tmp = striker.isOnStrike;
    striker.isOnStrike = nonStriker.isOnStrike;
    nonStriker.isOnStrike = tmp;
  }

  const curPs = partnershipsClone.find((p) => p.isCurrent);
  if (curPs && delivery.eventType !== 'wicket') {
    curPs.totalRuns += delivery.runsScored;
    if (isLegal) curPs.totalBalls += 1;
    curPs.batterARuns += delivery.runsScored;
    if (isLegal) curPs.batterABalls += 1;
  }

  const totalBallsLimit = match.totalOvers * 6;
  let nextStatus: MatchStatus = match.status;
  let nextNote = match.statusNote;
  if (match.target !== null) {
    const needed = match.target - inn.runs;
    const rem = totalBallsLimit - inn.balls;
    if (needed <= 0) {
      nextStatus = 'completed';
      nextNote = `${match.teamB.name} won by ${10 - inn.wickets} wickets`;
    } else if (rem <= 0 || inn.wickets >= 10) {
      nextStatus = 'completed';
      nextNote = `${match.teamA.name} won by ${needed - 1} runs`;
    } else {
      const rrr = calculateRequiredRunRate(match.target, inn.runs, rem);
      nextNote = `${match.teamB.name} need ${needed} runs in ${rem} balls (RRR ${rrr})`;
    }
  } else {
    nextNote = `${inn.teamCode} batting · CRR ${calculateRunRate(inn.runs, inn.balls)}`;
  }

  const ballId = `b_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const seq = Date.now();
  const timeNow = currentIstLabel();

  // Atomic batch for match update + new ball doc
  const batch = writeBatch(db);
  batch.set(doc(db, 'matches', match.id, 'balls', ballId), {
    id: ballId,
    over: completedOversBefore,
    ballInOver: ballInOverAfter,
    overLabel,
    batter: (striker?.name ?? 'Batter').slice(0, 80),
    bowler: (currentBowler?.name ?? 'Bowler').slice(0, 80),
    runsScored: delivery.runsScored,
    eventType: delivery.eventType,
    badgeLabel: delivery.badgeLabel.slice(0, 8),
    headline: delivery.headline.slice(0, 180),
    description: delivery.description.slice(0, 600),
    timestamp: timeNow,
    scoreAfter: `${inn.runs}/${inn.wickets}`,
    seq,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'matches', match.id), {
    innings: inningsClone,
    partnerships: partnershipsClone,
    status: nextStatus,
    statusNote: nextNote.slice(0, 200),
    updatedAt: serverTimestamp(),
  });

  // Fetch pending predictions for this match and settle eligible ones
  let resolvedCount = 0;
  let wonCount = 0;
  try {
    const pendingSnap = await getDocs(
      query(
        collection(db, 'predictions'),
        where('matchId', '==', match.id),
        where('status', '==', 'pending'),
        limit(40),
      ),
    );

    const userDeltas = new Map<string, { won: number; total: number; pts: number }>();

    for (const pDoc of pendingSnap.docs) {
      const p = pDoc.data();
      const market = p.market as PredictionMarket;
      const shouldResolve = market === 'next_ball' || (market === 'next_over' && overCompleted);
      if (!shouldResolve) continue;

      const outcome = resolvePredictionOutcome(
        {
          market,
          pickId: String(p.pickId),
          stakePoints: Number(p.stakePoints),
          multiplier: Number(p.multiplier),
        },
        {
          eventType: delivery.eventType,
          runsScored: delivery.runsScored,
          overRuns: overObj.runs,
        },
      );

      batch.update(pDoc.ref, {
        status: outcome.won ? 'won' : 'lost',
        awardedPoints: outcome.awardedPoints,
        resolvedAt: timeNow,
        resolutionNote: outcome.note.slice(0, 200),
      });

      const uid = String(p.userId);
      const prev = userDeltas.get(uid) ?? { won: 0, total: 0, pts: 0 };
      prev.total += 1;
      if (outcome.won) {
        prev.won += 1;
        prev.pts += outcome.awardedPoints;
        wonCount += 1;
      }
      userDeltas.set(uid, prev);
      resolvedCount += 1;
    }

    // Apply leaderboard point settlements
    for (const [uid, delta] of userDeltas.entries()) {
      const lbRef = doc(db, 'leaderboard', uid);
      const lbSnap = await getDoc(lbRef);
      if (!lbSnap.exists()) continue;
      const lb = lbSnap.data();
      const nextTotal = Number(lb.predictionsTotal ?? 0) + delta.total;
      const nextWon = Number(lb.predictionsWon ?? 0) + delta.won;
      const nextPoints = Number(lb.points ?? 0) + delta.pts;
      const nextStreak = delta.won > 0 ? Number(lb.streak ?? 0) + delta.won : 0;
      const nextAccuracy = nextTotal > 0 ? Math.round((nextWon / nextTotal) * 100) : 0;
      batch.update(lbRef, {
        points: nextPoints,
        predictionsTotal: nextTotal,
        predictionsWon: nextWon,
        accuracy: nextAccuracy,
        streak: nextStreak,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Prediction settlement lookup skipped:', err);
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `matches/${match.id}`);
  }

  return { resolvedCount, wonCount, overLabel };
}

export async function adminFetchUsers(): Promise<
  Array<{ uid: string; email: string; displayName: string; role: 'fan' | 'admin'; favoriteTeam: string }>
> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid ?? d.id),
        email: String(data.email ?? ''),
        displayName: String(data.displayName ?? 'Fan'),
        role: data.role === 'admin' ? 'admin' : 'fan',
        favoriteTeam: String(data.favoriteTeam ?? 'IND'),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function adminSetUserRole(
  currentAdminUid: string,
  targetUid: string,
  targetEmail: string,
  role: 'fan' | 'admin',
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUid), {
    role,
    updatedAt: serverTimestamp(),
  });
  if (role === 'admin') {
    batch.set(doc(db, 'admins', targetUid), {
      uid: targetUid,
      email: targetEmail.slice(0, 200),
      grantedAt: serverTimestamp(),
      grantedBy: currentAdminUid,
    });
  } else {
    batch.delete(doc(db, 'admins', targetUid));
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${targetUid}`);
  }
}
