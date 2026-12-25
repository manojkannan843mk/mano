import { useEffect, useState, type FormEvent } from 'react';
import { Shield, Database, Play, Pause, Plus, Users, Lock, RefreshCw, RotateCcw, FastForward, Radio } from 'lucide-react';
import {
  adminCreateMatch,
  adminFetchUsers,
  adminRecordBallAndSettle,
  adminSetUserRole,
  adminUpdateMatchStatus,
  seedMatchesToFirestore,
  BOOTSTRAPPED_ADMIN_EMAIL,
} from '../services/firestoreService';
import { extractFriendlyErrorMessage } from '../firebase';
import { api } from '../services/api';
import { formatOvers } from '../utils/cricket';
import type {
  BallEventType,
  CricketMatch,
  MatchStatus,
  SimulatorStatus,
  UserProfile,
} from '../types/cricket';

interface AdminConsoleViewProps {
  user: UserProfile | null;
  matches: CricketMatch[];
  demoMatch?: CricketMatch | null;
  demoStatus?: SimulatorStatus | null;
  demoBusy?: boolean;
  connectedFans?: number;
  onDemoPauseToggle?: () => void;
  onDemoStep?: () => void;
  onDemoCompleteOver?: () => void;
  onDemoReset?: () => void;
  onDemoIntervalChange?: (intervalMs: number) => void;
  onNotify: (msg: string) => void;
  onRequestAuth: () => void;
}

const DELIVERY_PRESETS: Array<{
  label: string;
  runsScored: number;
  eventType: BallEventType;
  badgeLabel: string;
  headline: string;
  description: string;
}> = [
  { label: '0 Dot', runsScored: 0, eventType: 'dot', badgeLabel: '0', headline: 'Tight line, no run', description: 'Good length on off stump defended calmly back down the pitch.' },
  { label: '1 Run', runsScored: 1, eventType: 'run', badgeLabel: '1', headline: 'Crisp single to deep cover', description: 'Opened the bat face smoothly and rotated strike with ease.' },
  { label: '2 Runs', runsScored: 2, eventType: 'run', badgeLabel: '2', headline: 'Hard-run two into the gap', description: 'Placed neatly between mid-wicket and long-on for a quick brace.' },
  { label: '4 Four', runsScored: 4, eventType: 'four', badgeLabel: '4', headline: 'FOUR! Raced past extra cover', description: 'Width offered and punished cleanly across the fast outfield.' },
  { label: '6 Six', runsScored: 6, eventType: 'six', badgeLabel: '6', headline: 'SIX! Launched over long-on', description: 'Clean arc off the sweet spot sailing high into the blue stands.' },
  { label: 'W Wicket', runsScored: 0, eventType: 'wicket', badgeLabel: 'W', headline: 'WICKET! Caught in the deep', description: 'Mistimed lofted stroke settles safely in the hands of the boundary rider.' },
];

export function AdminConsoleView({
  user,
  matches,
  demoMatch = null,
  demoStatus = null,
  demoBusy = false,
  connectedFans = 0,
  onDemoPauseToggle,
  onDemoStep,
  onDemoCompleteOver,
  onDemoReset,
  onDemoIntervalChange,
  onNotify,
  onRequestAuth,
}: AdminConsoleViewProps) {
  const [seeding, setSeeding] = useState(false);
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string>(matches[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<
    Array<{ uid: string; email: string; displayName: string; role: 'fan' | 'admin'; favoriteTeam: string }>
  >([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Create Match form state
  const [series, setSeries] = useState('India AI Open Showcase Series');
  const [matchNumber, setMatchNumber] = useState('Match 1');
  const [format, setFormat] = useState<'T20I' | 'T20' | 'ODI'>('T20');
  const [status, setStatus] = useState<MatchStatus>('live');
  const [totalOvers, setTotalOvers] = useState(20);
  const [teamAName, setTeamAName] = useState('Royal Challengers');
  const [teamACode, setTeamACode] = useState('RCB');
  const [teamBName, setTeamBName] = useState('Kolkata Knight Riders');
  const [teamBCode, setTeamBCode] = useState('KKR');
  const [stadium, setStadium] = useState('M. Chinnaswamy Stadium');
  const [city, setCity] = useState('Bengaluru, India');
  const [startTime, setStartTime] = useState('Live · 19:30 IST');

  const isAdmin = user?.role === 'admin' && Boolean(user.emailVerified);

  useEffect(() => {
    if (!selectedMatchId && matches.length > 0) {
      setSelectedMatchId(matches[0].id);
    }
  }, [matches, selectedMatchId]);

  const loadUsers = async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    try {
      const list = await adminFetchUsers();
      setUsers(list);
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void loadUsers();
    }
  }, [isAdmin]);

  if (!user || !isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#223654] bg-[#0F1C30] p-8 text-center space-y-4">
        <Lock className="w-10 h-10 text-amber-400 mx-auto" aria-hidden="true" />
        <h1 className="font-display text-3xl font-bold text-white">
          Admin Access Required
        </h1>
        <p className="text-sm text-slate-300 leading-relaxed">
          Match creation, live ball-by-ball updates, prediction settlement, and role management are
          restricted strictly to verified administrators by Firestore security rules.
        </p>
        {!user && (
          <button
            type="button"
            onClick={onRequestAuth}
            className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 cursor-pointer"
          >
            Sign In with Admin Account
          </button>
        )}
      </div>
    );
  }

  const activeMatch = matches.find((m) => m.id === selectedMatchId) ?? matches[0] ?? null;

  const handleSeedData = async () => {
    setSeeding(true);
    setError(null);
    try {
      const res = await api.getMatches();
      const count = await seedMatchesToFirestore(res.matches);
      onNotify(`Seeded ${count} matches and ball-by-ball logs into Cloud Firestore.`);
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateMatch = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusyMatchId('new');
    try {
      const newId = await adminCreateMatch({
        series,
        matchNumber,
        format,
        status,
        totalOvers,
        teamAName,
        teamACode,
        teamBName,
        teamBCode,
        stadium,
        city,
        startTime,
      });
      setSelectedMatchId(newId);
      onNotify(`Created match ${teamBCode.toUpperCase()} vs ${teamACode.toUpperCase()} in Firestore.`);
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    } finally {
      setBusyMatchId(null);
    }
  };

  const handlePushDelivery = async (preset: (typeof DELIVERY_PRESETS)[number]) => {
    if (!activeMatch) return;
    setError(null);
    setBusyMatchId(activeMatch.id);
    try {
      const res = await adminRecordBallAndSettle(activeMatch, preset);
      onNotify(
        `Recorded ${res.overLabel}: ${preset.headline}` +
          (res.resolvedCount > 0 ? ` · Settled ${res.resolvedCount} predictions (${res.wonCount} won)` : ''),
      );
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleStatusChange = async (matchId: string, nextStatus: MatchStatus) => {
    setBusyMatchId(matchId);
    setError(null);
    try {
      await adminUpdateMatchStatus(
        matchId,
        nextStatus,
        nextStatus === 'live'
          ? 'Match is live'
          : nextStatus === 'completed'
            ? 'Match completed'
            : 'Scheduled',
      );
      onNotify(`Updated match status to ${nextStatus}.`);
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleToggleRole = async (target: {
    uid: string;
    email: string;
    role: 'fan' | 'admin';
  }) => {
    if (target.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
      setError('Primary owner account remains admin.');
      return;
    }
    setError(null);
    const nextRole = target.role === 'admin' ? 'fan' : 'admin';
    try {
      await adminSetUserRole(user.id, target.uid, target.email, nextRole);
      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, role: nextRole } : u)),
      );
      onNotify(`Updated ${target.email} role to ${nextRole}.`);
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-4xl font-bold text-white flex items-center gap-2.5">
            <Shield className="w-7 h-7 text-emerald-400" aria-hidden="true" />
            Admin Match Console
          </h1>
          <p className="text-sm text-slate-300">
            Manage Firestore matches, push live deliveries, settle fan predictions, and control roles.
          </p>
        </div>

        <button
          type="button"
          disabled={seeding}
          onClick={() => void handleSeedData()}
          className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          <Database className="w-4 h-4" />
          {seeding ? 'Seeding…' : 'Seed Sample Matches to Firestore'}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {demoMatch && (
        <section className="rounded-2xl border border-emerald-500/35 bg-[#0F1C30] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-bold text-white flex items-center gap-2">
                <Radio className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                Live Demo Match Simulator (ID: demo)
              </h2>
              <p className="text-xs text-slate-300 tabular-nums">
                {demoMatch.teamB.name} vs {demoMatch.teamA.name} ·{' '}
                {demoMatch.innings[demoMatch.innings.length - 1]
                  ? `${demoMatch.innings[demoMatch.innings.length - 1].runs}/${demoMatch.innings[demoMatch.innings.length - 1].wickets} (${formatOvers(
                      demoMatch.innings[demoMatch.innings.length - 1].balls,
                    )} ov)`
                  : '0/0 (0.0 ov)'}{' '}
                · Seq #{demoStatus?.latestSeq ?? 0} · {connectedFans}{' '}
                {connectedFans === 1 ? 'fan' : 'fans'} watching
              </p>
            </div>
            <span
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                demoStatus?.completed
                  ? 'bg-sky-600/20 text-sky-300'
                  : demoStatus?.running
                    ? 'bg-emerald-600/20 text-emerald-300'
                    : 'bg-amber-600/20 text-amber-300'
              }`}
            >
              {demoStatus?.completed
                ? 'Match Completed'
                : demoStatus?.running
                  ? `Running (${Math.round((demoStatus.intervalMs ?? 3000) / 1000)}s)`
                  : 'Paused'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onDemoPauseToggle && (
              <button
                type="button"
                disabled={demoBusy || Boolean(demoStatus?.completed)}
                onClick={onDemoPauseToggle}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A4266] bg-[#15253D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B2F4D] disabled:opacity-50 cursor-pointer"
              >
                {demoStatus?.running ? (
                  <>
                    <Pause className="w-3.5 h-3.5 text-amber-400" />
                    Pause Auto-Sim
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-emerald-400" />
                    Resume Auto-Sim
                  </>
                )}
              </button>
            )}
            {onDemoStep && (
              <button
                type="button"
                disabled={demoBusy || Boolean(demoStatus?.completed)}
                onClick={onDemoStep}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Bowl Next Ball
              </button>
            )}
            {onDemoCompleteOver && (
              <button
                type="button"
                disabled={demoBusy || Boolean(demoStatus?.completed)}
                onClick={onDemoCompleteOver}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                Complete Over (Settle Picks)
              </button>
            )}
            {onDemoReset && (
              <button
                type="button"
                disabled={demoBusy}
                onClick={onDemoReset}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A4266] bg-[#0B1526] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-red-400 hover:text-red-200 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Demo Match
              </button>
            )}
            {onDemoIntervalChange && (
              <div className="flex items-center gap-1.5 ml-auto text-xs text-slate-400">
                <span>Speed:</span>
                {[1000, 2000, 3000, 5000].map((ms) => (
                  <button
                    key={ms}
                    type="button"
                    disabled={demoBusy}
                    onClick={() => onDemoIntervalChange(ms)}
                    className={`px-2.5 py-1 rounded-md font-mono font-semibold cursor-pointer ${
                      demoStatus?.intervalMs === ms
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#08111F] text-slate-300 hover:text-white'
                    }`}
                  >
                    {ms / 1000}s
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Live Ball Recorder */}
        <section className="lg:col-span-7 rounded-2xl border border-[#223654] bg-[#0F1C30] p-6 space-y-5">
          <h2 className="font-display text-2xl font-bold text-white flex items-center gap-2">
            <Play className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            Push Live Delivery &amp; Settle Predictions
          </h2>

          {matches.length === 0 ? (
            <p className="text-sm text-slate-400">
              No matches in Firestore yet. Click "Seed Sample Matches to Firestore" above or create a new match.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMatchId(m.id)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                      activeMatch?.id === m.id
                        ? 'border-emerald-500 bg-emerald-600/20 text-emerald-200'
                        : 'border-[#223654] bg-[#08111F] text-slate-300'
                    }`}
                  >
                    {m.teamB.shortName} vs {m.teamA.shortName} ({m.status})
                  </button>
                ))}
              </div>

              {activeMatch && (
                <div className="space-y-4 border-t border-[#223654] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {activeMatch.teamB.name} vs {activeMatch.teamA.name}
                      </div>
                      <div className="text-xs text-slate-400">{activeMatch.statusNote}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(['live', 'upcoming', 'completed'] as MatchStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={busyMatchId === activeMatch.id || activeMatch.status === st}
                          onClick={() => void handleStatusChange(activeMatch.id, st)}
                          className={`px-2.5 py-1 text-xs rounded-md border capitalize cursor-pointer ${
                            activeMatch.status === st
                              ? 'border-emerald-400 bg-emerald-600/20 text-emerald-200'
                              : 'border-[#223654] bg-[#08111F] text-slate-400 hover:text-white'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {DELIVERY_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={
                          busyMatchId === activeMatch.id || activeMatch.status !== 'live'
                        }
                        onClick={() => void handlePushDelivery(preset)}
                        className="rounded-xl border border-[#2A4266] bg-[#15253D] px-3 py-3 text-xs font-semibold text-white hover:border-emerald-400 hover:bg-[#1B2F4D] disabled:opacity-50 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Create New Match */}
        <section className="lg:col-span-5 rounded-2xl border border-[#223654] bg-[#0F1C30] p-6 space-y-4">
          <h2 className="font-display text-2xl font-bold text-white flex items-center gap-2">
            <Plus className="w-5 h-5 text-sky-400" aria-hidden="true" />
            Create Match
          </h2>
          <form onSubmit={handleCreateMatch} className="space-y-3 text-xs">
            <input
              type="text"
              required
              value={series}
              onChange={(e) => setSeries(e.target.value)}
              placeholder="Series name"
              className="w-full rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={matchNumber}
                onChange={(e) => setMatchNumber(e.target.value)}
                placeholder="Match #"
                className="rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as 'T20I' | 'T20' | 'ODI')}
                className="rounded-lg border border-[#223654] bg-[#08111F] px-2 py-2 text-white"
              >
                <option value="T20">T20</option>
                <option value="T20I">T20I</option>
                <option value="ODI">ODI</option>
              </select>
              <input
                type="number"
                min={1}
                max={50}
                value={totalOvers}
                onChange={(e) => setTotalOvers(Number(e.target.value))}
                className="rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={teamBName}
                onChange={(e) => setTeamBName(e.target.value)}
                placeholder="Batting Team"
                className="col-span-2 rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
              <input
                type="text"
                required
                value={teamBCode}
                onChange={(e) => setTeamBCode(e.target.value.toUpperCase())}
                placeholder="Code"
                maxLength={6}
                className="rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={teamAName}
                onChange={(e) => setTeamAName(e.target.value)}
                placeholder="Bowling Team"
                className="col-span-2 rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
              <input
                type="text"
                required
                value={teamACode}
                onChange={(e) => setTeamACode(e.target.value.toUpperCase())}
                placeholder="Code"
                maxLength={6}
                className="rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={stadium}
                onChange={(e) => setStadium(e.target.value)}
                placeholder="Stadium"
                className="rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
                className="rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MatchStatus)}
                className="rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              >
                <option value="live">Live</option>
                <option value="upcoming">Upcoming</option>
                <option value="completed">Completed</option>
              </select>
              <input
                type="text"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                placeholder="Start time"
                className="rounded-lg border border-[#223654] bg-[#08111F] px-3 py-2 text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busyMatchId === 'new'}
              className="w-full rounded-lg bg-emerald-600 py-2.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
            >
              {busyMatchId === 'new' ? 'Creating…' : 'Publish Match to Firestore'}
            </button>
          </form>
        </section>
      </div>

      {/* Role Management Table */}
      <section className="rounded-2xl border border-[#223654] bg-[#0F1C30] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#223654] px-6 py-4">
          <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            User Roles (Fan &amp; Admin)
          </h2>
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loadingUsers}
            className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left text-sm min-w-[520px]">
            <thead>
              <tr className="border-b border-[#223654] text-xs text-slate-400">
                <th className="px-6 py-3">User</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Team</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-6 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#223654]/60">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-xs text-slate-400">
                    No registered user documents loaded yet.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isOwner = u.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
                  return (
                    <tr key={u.uid}>
                      <td className="px-6 py-3 font-medium text-white">{u.displayName}</td>
                      <td className="px-4 py-3 text-xs text-slate-300">{u.email}</td>
                      <td className="px-4 py-3 text-xs text-slate-400">{u.favoriteTeam}</td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={u.role === 'admin' ? 'text-emerald-400' : 'text-slate-300'}>
                          {u.role === 'admin' ? 'Admin' : 'Fan'}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-right">
                        {isOwner ? (
                          <span className="text-xs text-slate-500">Owner</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleToggleRole(u)}
                            className="rounded-lg border border-[#2A4266] bg-[#15253D] px-3 py-1 text-xs font-medium text-slate-200 hover:border-emerald-400 cursor-pointer"
                          >
                            {u.role === 'admin' ? 'Demote to Fan' : 'Promote to Admin'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
