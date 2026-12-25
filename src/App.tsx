import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { onAuthStateChanged, sendEmailVerification, signOut } from 'firebase/auth';
import { MailWarning, RefreshCw } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { DashboardView } from './components/DashboardView';
import { MatchCentreView } from './components/MatchCentreView';
import { PredictionsView } from './components/PredictionsView';
import { LeaderboardView } from './components/LeaderboardView';
import { AiStudioView } from './components/AiStudioView';
import { AuthView } from './components/AuthView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { auth, extractFriendlyErrorMessage, testConnection } from './firebase';
import { api } from './services/api';
import { mergeBallsDescending } from './utils/seqDedup';
import {
  adminRecordBallAndSettle,
  subscribeBalls,
  subscribeLeaderboard,
  subscribeMatches,
  subscribePredictions,
  syncFirebaseUserProfile,
} from './services/firestoreService';
import type {
  AiInningsSummary,
  BallEvent,
  BallEventType,
  CricketMatch,
  LeaderboardEntry,
  NavSection,
  PredictionRecord,
  SimulatorStatus,
  UserProfile,
} from './types/cricket';

const DEMO_LAST_SEQ_KEY = 'krikbuzz_demo_last_seen_seq';

function readStoredLastSeq(): number {
  try {
    const raw = window.localStorage.getItem(DEMO_LAST_SEQ_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function writeStoredLastSeq(seq: number): void {
  try {
    window.localStorage.setItem(DEMO_LAST_SEQ_KEY, String(Math.max(0, Math.floor(seq))));
  } catch {
    // ignore storage errors
  }
}

const QUICK_DELIVERY_DECK: Array<{
  runsScored: number;
  eventType: BallEventType;
  badgeLabel: string;
  headline: string;
  description: string;
}> = [
  {
    runsScored: 1,
    eventType: 'run',
    badgeLabel: '1',
    headline: 'Smart single down to long-off',
    description: 'Punched gently into the gap to keep the scoreboard ticking.',
  },
  {
    runsScored: 4,
    eventType: 'four',
    badgeLabel: '4',
    headline: 'FOUR! Timed crisply past point',
    description: 'Width outside off punished with a textbook square drive across the turf.',
  },
  {
    runsScored: 0,
    eventType: 'dot',
    badgeLabel: '0',
    headline: 'Sharp length ball, dot',
    description: 'Hit the hard length and forced a watchful defensive push back to the bowler.',
  },
  {
    runsScored: 6,
    eventType: 'six',
    badgeLabel: '6',
    headline: 'SIX! High and handsome over mid-wicket',
    description: 'Picked up cleanly off the pads and launched deep into the night sky.',
  },
  {
    runsScored: 2,
    eventType: 'run',
    badgeLabel: '2',
    headline: 'Hard-run two to deep square',
    description: 'Excellent running between the wickets puts pressure right back on the field.',
  },
  {
    runsScored: 0,
    eventType: 'wicket',
    badgeLabel: 'W',
    headline: 'WICKET! Taken at deep cover',
    description: 'Tried to clear the boundary off a slower cutter and sliced it straight to the fielder.',
  },
];

function getInitialSection(): NavSection {
  try {
    const param = new URLSearchParams(window.location.search).get('section');
    const valid: NavSection[] = ['dashboard', 'match', 'predictions', 'leaderboard', 'ai', 'auth', 'admin'];
    if (param && valid.includes(param as NavSection)) {
      return param as NavSection;
    }
  } catch {
    // ignore URL errors
  }
  return 'dashboard';
}

function KrikbuzzApp() {
  const [section, setSection] = useState<NavSection>(getInitialSection);
  const [firestoreMatches, setFirestoreMatches] = useState<CricketMatch[]>([]);
  const [sampleMatches, setSampleMatches] = useState<CricketMatch[]>([]);
  const [demoMatch, setDemoMatch] = useState<CricketMatch | null>(null);
  const [demoStatus, setDemoStatus] = useState<SimulatorStatus | null>(null);
  const [demoLastSeenSeq, setDemoLastSeenSeq] = useState<number>(() => readStoredLastSeq());
  const [demoBusy, setDemoBusy] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [connectedFans, setConnectedFans] = useState(0);
  const [autoDemoSummary, setAutoDemoSummary] = useState<AiInningsSummary | null>(null);
  const [liveDemoPredictions, setLiveDemoPredictions] = useState<PredictionRecord[]>([]);
  const [liveDemoPoints, setLiveDemoPoints] = useState<number | null>(null);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const lastReceivedSeqRef = useRef<number>(readStoredLastSeq());
  const [activeMatchBalls, setActiveMatchBalls] = useState<BallEvent[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [firestoreLeaderboard, setFirestoreLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [sampleLeaderboard, setSampleLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [deckIndex, setDeckIndex] = useState(0);
  const [verifyingBusy, setVerifyingBusy] = useState(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Verify Firestore connectivity once on boot
  useEffect(() => {
    void testConnection();
  }, []);

  // Load live demo match + read-only sample preview fallback from Express
  const loadSampleFallback = useCallback(async () => {
    try {
      const [matchRes, lbRes] = await Promise.all([
        api.getMatches(),
        api.getLeaderboard(),
      ]);
      const serverDemo = matchRes.matches.find((m) => m.id === 'demo') ?? null;
      const others = matchRes.matches.filter((m) => m.id !== 'demo');
      if (serverDemo) {
        setDemoMatch(serverDemo);
      }
      if (matchRes.simulator) {
        setDemoStatus(matchRes.simulator);
        // Initialize lastSeenSeq on very first visit so fresh users aren't flooded
        setDemoLastSeenSeq((prev) => {
          if (prev === 0 && matchRes.simulator!.latestSeq > 0) {
            writeStoredLastSeq(matchRes.simulator!.latestSeq);
            return matchRes.simulator!.latestSeq;
          }
          // If server restarted with a lower seq than stored, align cleanly
          if (prev > matchRes.simulator!.latestSeq) {
            writeStoredLastSeq(matchRes.simulator!.latestSeq);
            return matchRes.simulator!.latestSeq;
          }
          return prev;
        });
      }
      setSampleMatches(others);
      setSampleLeaderboard(lbRes.leaderboard);
      setSelectedMatchId((prev) => prev || serverDemo?.id || others[0]?.id || 'demo');
    } catch (err) {
      setLoadError((prev) => prev ?? (err instanceof Error ? err.message : 'Unable to load match data.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSampleFallback();
  }, [loadSampleFallback]);

  // Keep live demo over-predictions & participant points synced
  useEffect(() => {
    void api
      .getLivePredictions('demo', user?.id)
      .then((res) => {
        setLiveDemoPredictions(res.predictions);
        setLiveDemoPoints(res.participant ? res.participant.points : null);
      })
      .catch(() => {});
  }, [user?.id]);

  // Real-time Socket.IO connection for live `demo` match (sub-second broadcast, presence, dedup, reconnect replay)
  useEffect(() => {
    let closed = false;
    const socket: Socket = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    });

    const applyUniqueCommentary = (baseMatch: CricketMatch, incomingBalls: BallEvent[]) => {
      const merged = mergeBallsDescending(baseMatch.commentary, incomingBalls, seenSeqsRef.current);
      if (merged.highestSeq > lastReceivedSeqRef.current) {
        lastReceivedSeqRef.current = merged.highestSeq;
      }
      return {
        match: { ...baseMatch, commentary: merged.items },
        added: merged.added,
      };
    };

    socket.on('connect', () => {
      if (closed) return;
      setSocketConnected(true);
      socket.emit('match:join', {
        matchId: 'demo',
        lastSeenSeq: lastReceivedSeqRef.current,
      });
    });

    socket.on('disconnect', () => {
      if (closed) return;
      setSocketConnected(false);
    });

    socket.on(
      'match:snapshot',
      (payload: {
        match: CricketMatch;
        status: SimulatorStatus;
        latestSeq: number;
        connectedFans: number;
      }) => {
        if (closed) return;
        // If server restarted with a smaller sequence number, reset our dedup set cleanly
        if (payload.latestSeq < lastReceivedSeqRef.current) {
          seenSeqsRef.current = new Set();
          lastReceivedSeqRef.current = 0;
        }
        const { match: mergedMatch } = applyUniqueCommentary(payload.match, payload.match.commentary);
        setDemoMatch(mergedMatch);
        setDemoStatus(payload.status);
        setConnectedFans(payload.connectedFans ?? payload.status.connectedClients ?? 0);
        setDemoLastSeenSeq((prev) => {
          if (prev === 0 || prev > payload.latestSeq) {
            writeStoredLastSeq(payload.latestSeq);
            return payload.latestSeq;
          }
          return prev;
        });
      },
    );

    socket.on(
      'match:replay',
      (payload: { afterSeq: number; latestSeq: number; balls: BallEvent[] }) => {
        if (closed || !payload.balls || payload.balls.length === 0) return;
        setDemoMatch((prev) => {
          if (!prev) return prev;
          const { match: updated, added } = applyUniqueCommentary(prev, payload.balls);
          if (added.length > 0) {
            const first = added[0].seq ?? payload.afterSeq + 1;
            const last = added[added.length - 1].seq ?? payload.latestSeq;
            showToast(`Reconnected · Replayed ${added.length} missed ${added.length === 1 ? 'ball' : 'balls'} (#${first}–#${last}) in order.`);
          }
          return updated;
        });
      },
    );

    socket.on(
      'match:ball',
      (payload: { seq: number; ball: BallEvent; match: CricketMatch; status: SimulatorStatus }) => {
        if (closed) return;
        // Idempotent guard: strictly ignore duplicate sequence numbers
        if (seenSeqsRef.current.has(payload.seq)) {
          return;
        }
        seenSeqsRef.current.add(payload.seq);
        if (payload.seq > lastReceivedSeqRef.current) {
          lastReceivedSeqRef.current = payload.seq;
        }
        setDemoMatch(payload.match);
        setDemoStatus(payload.status);
        if (typeof payload.status.connectedClients === 'number') {
          setConnectedFans(payload.status.connectedClients);
        }
      },
    );

    socket.on('match:presence', (payload: { matchId: string; connectedFans: number }) => {
      if (closed || payload.matchId !== 'demo') return;
      setConnectedFans(payload.connectedFans);
    });

    socket.on('match:status', (status: SimulatorStatus) => {
      if (closed) return;
      setDemoStatus(status);
      if (typeof status.connectedClients === 'number') {
        setConnectedFans(status.connectedClients);
      }
    });

    socket.on(
      'match:innings_ended',
      (payload: { inningsLabel: string; scoreLine: string }) => {
        if (closed) return;
        showToast(`${payload.inningsLabel} ended (${payload.scoreLine}) · Generating AI summary…`);
      },
    );

    socket.on(
      'match:ai_summary',
      (payload: { matchId: string; summary: AiInningsSummary }) => {
        if (closed || payload.matchId !== 'demo') return;
        setAutoDemoSummary(payload.summary);
        showToast('AI Innings Summary ready with 3 key highlights.');
      },
    );

    socket.on(
      'leaderboard:updated',
      (payload: { leaderboard: LeaderboardEntry[] }) => {
        if (closed || !Array.isArray(payload.leaderboard)) return;
        setSampleLeaderboard(payload.leaderboard);
      },
    );

    socket.on(
      'prediction:created',
      (payload: { matchId: string; prediction: PredictionRecord }) => {
        if (closed || payload.matchId !== 'demo') return;
        setLiveDemoPredictions((prev) =>
          prev.some((p) => p.id === payload.prediction.id)
            ? prev
            : [payload.prediction, ...prev],
        );
      },
    );

    socket.on(
      'prediction:settled',
      (payload: {
        matchId: string;
        overNumber: number;
        runsInOver: number;
        settled: PredictionRecord[];
        leaderboard: LeaderboardEntry[];
      }) => {
        if (closed || payload.matchId !== 'demo') return;
        setSampleLeaderboard(payload.leaderboard);
        setLiveDemoPredictions((prev) =>
          prev.map((p) => payload.settled.find((s) => s.id === p.id) ?? p),
        );
        if (payload.settled.length > 0) {
          const won = payload.settled.filter((s) => s.status === 'won').length;
          showToast(
            `Over ${payload.overNumber} finished (${payload.runsInOver} runs) · Settled ${payload.settled.length} over pick${payload.settled.length === 1 ? '' : 's'} (${won} won).`,
          );
        }
      },
    );

    socket.on(
      'match:reset',
      (payload: { match: CricketMatch; status: SimulatorStatus }) => {
        if (closed) return;
        seenSeqsRef.current = new Set();
        lastReceivedSeqRef.current = payload.status.latestSeq;
        setAutoDemoSummary(null);
        setLiveDemoPredictions([]);
        setDemoMatch(payload.match);
        setDemoStatus(payload.status);
        writeStoredLastSeq(payload.status.latestSeq);
        setDemoLastSeenSeq(payload.status.latestSeq);
      },
    );

    return () => {
      closed = true;
      socket.emit('match:leave', { matchId: 'demo' });
      socket.disconnect();
    };
  }, [showToast]);

  // Auth readiness gate via Firebase Authentication
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setPredictions([]);
        setAuthReady(true);
        return;
      }
      try {
        const profile = await syncFirebaseUserProfile(fbUser);
        setUser(profile);
      } catch (err) {
        console.error('Failed to sync user profile:', err);
        setUser({
          id: fbUser.uid,
          name: fbUser.displayName ?? fbUser.email?.split('@')[0] ?? 'Cricket Fan',
          email: fbUser.email ?? '',
          favoriteTeam: 'IND',
          role: 'fan',
          emailVerified: fbUser.emailVerified,
          points: 1000,
          predictionsTotal: 0,
          predictionsWon: 0,
          streak: 0,
          avatarUrl: fbUser.photoURL ?? undefined,
        });
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  // Real-time Firestore matches subscription
  useEffect(() => {
    const unsub = subscribeMatches(
      (rows) => {
        setFirestoreMatches(rows);
        if (rows.length > 0) {
          setSelectedMatchId((prev) =>
            prev && rows.some((r) => r.id === prev) ? prev : rows[0].id,
          );
          setLoading(false);
          setLoadError(null);
        }
      },
      (err) => {
        console.warn('Matches Firestore subscription unavailable:', err.message);
      },
    );
    return () => unsub();
  }, []);

  // Real-time Firestore leaderboard subscription
  useEffect(() => {
    const unsub = subscribeLeaderboard(
      (entries) => {
        setFirestoreLeaderboard(entries);
      },
      (err) => {
        console.warn('Leaderboard Firestore subscription unavailable:', err.message);
      },
    );
    return () => unsub();
  }, []);

  // Sync authenticated user's live points & stats from Firestore leaderboard stream
  useEffect(() => {
    if (!user || firestoreLeaderboard.length === 0) return;
    const myEntry = firestoreLeaderboard.find((e) => e.userId === user.id);
    if (!myEntry) return;
    if (
      myEntry.points !== user.points ||
      myEntry.predictionsTotal !== user.predictionsTotal ||
      myEntry.predictionsWon !== user.predictionsWon ||
      myEntry.streak !== user.streak
    ) {
      setUser((prev) =>
        prev
          ? {
              ...prev,
              points: myEntry.points,
              predictionsTotal: myEntry.predictionsTotal,
              predictionsWon: myEntry.predictionsWon,
              streak: myEntry.streak,
            }
          : prev,
      );
    }
  }, [firestoreLeaderboard, user]);

  const isUsingSamplePreview = firestoreMatches.length === 0;
  const rawMatches = isUsingSamplePreview ? sampleMatches : firestoreMatches;
  const leaderboard = firestoreLeaderboard.length > 0 ? firestoreLeaderboard : sampleLeaderboard;

  // Real-time ball-by-ball commentary subscription for selected Firestore match
  useEffect(() => {
    if (isUsingSamplePreview || !selectedMatchId || selectedMatchId === 'demo') {
      setActiveMatchBalls([]);
      return;
    }
    const unsub = subscribeBalls(
      selectedMatchId,
      (balls) => setActiveMatchBalls(balls),
      (err) => console.warn('Balls subscription warning:', err.message),
    );
    return () => unsub();
  }, [isUsingSamplePreview, selectedMatchId]);

  // Real-time predictions subscription strictly after Auth ready & email verified
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setPredictions([]);
      return;
    }
    const unsub = subscribePredictions(
      user,
      (rows) => setPredictions(rows),
      (err) => console.warn('Predictions subscription warning:', err.message),
    );
    return () => unsub();
  }, [authReady, user?.id, user?.role, user?.emailVerified]);

  const matches = useMemo(() => {
    const base = isUsingSamplePreview
      ? rawMatches
      : rawMatches.map((m) =>
          m.id === selectedMatchId ? { ...m, commentary: activeMatchBalls } : m,
        );
    if (demoMatch && !base.some((m) => m.id === 'demo')) {
      return [demoMatch, ...base];
    }
    return base;
  }, [rawMatches, isUsingSamplePreview, selectedMatchId, activeMatchBalls, demoMatch]);

  const demoMissedCount =
    demoStatus && demoStatus.latestSeq > demoLastSeenSeq
      ? demoStatus.latestSeq - demoLastSeenSeq
      : 0;

  // When actively viewing demo on dashboard/match centre while NOT behind from a prior session, keep lastSeenSeq synced only via explicit catch-up or initial load
  const handleDemoCatchUp = useCallback((latestSeq: number) => {
    writeStoredLastSeq(latestSeq);
    setDemoLastSeenSeq(latestSeq);
  }, []);

  const handleDemoPauseToggle = useCallback(async () => {
    setDemoBusy(true);
    try {
      const res = demoStatus?.running
        ? await api.pauseSimulator()
        : await api.startSimulator(3000);
      setDemoStatus(res.status);
      setDemoMatch(res.match);
      showToast(res.status.running ? 'Demo simulator resumed (1 ball every 3s).' : 'Demo simulator paused.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not toggle simulator.');
    } finally {
      setDemoBusy(false);
    }
  }, [demoStatus?.running, showToast]);

  const handleDemoStep = useCallback(async () => {
    setDemoBusy(true);
    try {
      const res = await api.stepSimulator();
      setDemoMatch(res.match);
      setDemoStatus(res.status);
      showToast(`Seq #${res.ball.seq} (${res.ball.overLabel}): ${res.ball.headline}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not advance demo ball.');
    } finally {
      setDemoBusy(false);
    }
  }, [showToast]);

  const handleDemoReset = useCallback(async () => {
    setDemoBusy(true);
    try {
      const res = await api.resetSimulator(0, true);
      setDemoMatch(res.match);
      setDemoStatus(res.status);
      setLiveDemoPredictions([]);
      writeStoredLastSeq(res.status.latestSeq);
      setDemoLastSeenSeq(res.status.latestSeq);
      showToast('Demo match reset to 0/0 (0.0 ov). Auto-scoring restarted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reset demo match.');
    } finally {
      setDemoBusy(false);
    }
  }, [showToast]);

  const handleDemoCompleteOver = useCallback(async () => {
    setDemoBusy(true);
    try {
      const res = await api.completeOverSimulator();
      setDemoMatch(res.match);
      setDemoStatus(res.status);
      showToast('Current over completed. Any pending over predictions settled.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not complete over.');
    } finally {
      setDemoBusy(false);
    }
  }, [showToast]);

  const handleDemoIntervalChange = useCallback(
    async (intervalMs: number) => {
      setDemoBusy(true);
      try {
        const res = await api.startSimulator(intervalMs);
        setDemoStatus(res.status);
        setDemoMatch(res.match);
        showToast(`Demo simulator speed set to 1 ball every ${intervalMs / 1000}s.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not update speed.');
      } finally {
        setDemoBusy(false);
      }
    },
    [showToast],
  );

  const selectedMatch =
    matches.find((m) => m.id === selectedMatchId) ?? matches[0] ?? null;

  const isAdmin = user?.role === 'admin' && Boolean(user.emailVerified);

  const handleSimulateBall = async (matchId: string) => {
    if (!isAdmin) {
      showToast('Only verified administrators can record live deliveries.');
      return;
    }
    const targetMatch = matches.find((m) => m.id === matchId);
    if (!targetMatch || isUsingSamplePreview) {
      showToast('Seed matches into Firestore from the Admin Console first.');
      return;
    }
    setSimulating(true);
    try {
      const delivery = QUICK_DELIVERY_DECK[deckIndex % QUICK_DELIVERY_DECK.length];
      setDeckIndex((idx) => idx + 1);
      const res = await adminRecordBallAndSettle(targetMatch, delivery);
      showToast(
        `${res.overLabel}: ${delivery.headline}` +
          (res.resolvedCount > 0
            ? ` · Settled ${res.resolvedCount} predictions (${res.wonCount} won)`
            : ''),
      );
    } catch (err) {
      showToast(extractFriendlyErrorMessage(err));
    } finally {
      setSimulating(false);
    }
  };

  const handleAuthSuccess = (signedInUser: UserProfile, isNewAccount?: boolean) => {
    setUser(signedInUser);
    if (!isNewAccount || signedInUser.emailVerified) {
      setSection('dashboard');
      showToast(
        `Welcome, ${signedInUser.name}! (${signedInUser.role === 'admin' ? 'Admin · ' : ''}${signedInUser.points.toLocaleString()} pts)`,
      );
    } else {
      setSection('dashboard');
      showToast('Account created! Verify your email to unlock chat and predictions.');
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setUser(null);
      setPredictions([]);
      if (section === 'admin') setSection('dashboard');
      showToast('Signed out.');
    } catch (err) {
      showToast(extractFriendlyErrorMessage(err));
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyingBusy(true);
    try {
      await sendEmailVerification(auth.currentUser);
      showToast('Verification email sent. Check your inbox and spam folder.');
    } catch (err) {
      showToast(extractFriendlyErrorMessage(err));
    } finally {
      setVerifyingBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyingBusy(true);
    try {
      await auth.currentUser.reload();
      const profile = await syncFirebaseUserProfile(auth.currentUser);
      setUser(profile);
      showToast(
        profile.emailVerified
          ? 'Email verified! Fan chat and predictions are now unlocked.'
          : 'Still awaiting email verification. Click the link in your email first.',
      );
    } catch (err) {
      showToast(extractFriendlyErrorMessage(err));
    } finally {
      setVerifyingBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#08111F] text-slate-100">
      <Navbar
        activeSection={section}
        onNavigate={setSection}
        user={user}
        onLogout={() => void handleLogout()}
      />

      {user && !user.emailVerified && (
        <div className="border-b border-amber-500/40 bg-amber-950/35">
          <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-2.5 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <MailWarning className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span>
                Verify <strong>{user.email}</strong> to unlock fan chat, predictions, and cloud points sync.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={verifyingBusy}
                onClick={() => void handleResendVerification()}
                className="rounded-md border border-amber-400/50 px-3 py-1 font-medium hover:bg-amber-500/20 disabled:opacity-60 cursor-pointer"
              >
                Resend Email
              </button>
              <button
                type="button"
                disabled={verifyingBusy}
                onClick={() => void handleRefreshVerification()}
                className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-3 py-1 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${verifyingBusy ? 'animate-spin' : ''}`} />
                Refresh Status
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {section === 'admin' ? (
          <AdminConsoleView
            user={user}
            matches={firestoreMatches}
            demoMatch={demoMatch}
            demoStatus={demoStatus}
            demoBusy={demoBusy}
            connectedFans={connectedFans}
            onDemoPauseToggle={() => void handleDemoPauseToggle()}
            onDemoStep={() => void handleDemoStep()}
            onDemoCompleteOver={() => void handleDemoCompleteOver()}
            onDemoReset={() => void handleDemoReset()}
            onDemoIntervalChange={(ms) => void handleDemoIntervalChange(ms)}
            onNotify={showToast}
            onRequestAuth={() => setSection('auth')}
          />
        ) : section === 'auth' ? (
          <AuthView onAuthSuccess={handleAuthSuccess} />
        ) : loading ? (
          <div className="space-y-6 animate-pulse">
            <div className="h-[340px] rounded-2xl bg-[#0F1C30] border border-[#223654]" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-32 rounded-xl bg-[#0F1C30] border border-[#223654]" />
              ))}
            </div>
          </div>
        ) : loadError && matches.length === 0 ? (
          <div className="rounded-2xl border border-red-500/40 bg-red-950/20 p-8 text-center space-y-4">
            <p className="text-sm text-red-200">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadSampleFallback()}
              className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : !selectedMatch ? (
          <div className="rounded-2xl border border-[#223654] bg-[#0F1C30] p-12 text-center text-sm text-slate-400">
            No matches available right now.
          </div>
        ) : (
          <>
            {section === 'dashboard' && (
              <DashboardView
                matches={matches}
                selectedMatch={selectedMatch}
                leaderboard={leaderboard}
                user={user}
                isUsingSamplePreview={isUsingSamplePreview}
                demoStatus={demoStatus}
                demoLastSeenSeq={demoLastSeenSeq}
                demoMissedCount={demoMissedCount}
                demoBusy={demoBusy}
                socketConnected={socketConnected}
                connectedFans={connectedFans}
                onDemoPauseToggle={() => void handleDemoPauseToggle()}
                onDemoStep={() => void handleDemoStep()}
                onDemoReset={() => void handleDemoReset()}
                onDemoCatchUp={handleDemoCatchUp}
                onSelectMatch={(id) => setSelectedMatchId(id)}
                onNavigate={setSection}
                onSimulateBall={(id) => void handleSimulateBall(id)}
                simulating={simulating}
              />
            )}

            {section === 'match' && (
              <MatchCentreView
                match={selectedMatch}
                matches={matches}
                user={user}
                isUsingSamplePreview={isUsingSamplePreview}
                simulating={simulating}
                demoStatus={demoStatus}
                demoLastSeenSeq={demoLastSeenSeq}
                demoMissedCount={demoMissedCount}
                demoBusy={demoBusy}
                socketConnected={socketConnected}
                connectedFans={connectedFans}
                autoDemoSummary={autoDemoSummary}
                onDemoPauseToggle={() => void handleDemoPauseToggle()}
                onDemoStep={() => void handleDemoStep()}
                onDemoReset={() => void handleDemoReset()}
                onDemoCatchUp={handleDemoCatchUp}
                onSelectMatch={(id) => setSelectedMatchId(id)}
                onSimulateBall={(id) => void handleSimulateBall(id)}
                onNavigate={setSection}
              />
            )}

            {section === 'predictions' && (
              <PredictionsView
                matches={matches}
                selectedMatch={selectedMatch}
                user={user}
                predictions={predictions}
                liveDemoPredictions={liveDemoPredictions}
                liveDemoPoints={liveDemoPoints}
                isUsingSamplePreview={isUsingSamplePreview}
                simulating={simulating}
                onSelectMatch={(id) => setSelectedMatchId(id)}
                onSimulateBall={(id) => void handleSimulateBall(id)}
                onLivePredictionPlaced={(pred, pts, board) => {
                  setLiveDemoPredictions((prev) =>
                    prev.some((p) => p.id === pred.id) ? prev : [pred, ...prev],
                  );
                  setLiveDemoPoints(pts);
                  setSampleLeaderboard(board);
                }}
                onNavigate={setSection}
                onNotify={showToast}
              />
            )}

            {section === 'leaderboard' && (
              <LeaderboardView
                leaderboard={leaderboard}
                user={user}
                onNavigate={setSection}
              />
            )}

            {section === 'ai' && (
              <AiStudioView
                matches={matches}
                selectedMatch={selectedMatch}
                autoDemoSummary={autoDemoSummary}
                onSelectMatch={(id) => setSelectedMatchId(id)}
              />
            )}
          </>
        )}
      </main>

      {/* Live non-blocking toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-emerald-500/50 bg-[#0F1C30]/95 backdrop-blur-md px-4 py-3 text-xs font-medium text-slate-100 shadow-lg"
        >
          {toast}
        </div>
      )}

      <footer className="border-t border-[#223654]/80 bg-[#08111F] mt-10">
        <div className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
          <span>
            Krikbuzz Live · AI Cricket Match Centre · Built for the India AI Open Hackathon
          </span>
          <span>
            {isUsingSamplePreview ? 'Sample match preview' : 'Synced with Cloud Firestore'} · Points-only fan predictions (no real money or betting)
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <KrikbuzzApp />
    </ErrorBoundary>
  );
}
