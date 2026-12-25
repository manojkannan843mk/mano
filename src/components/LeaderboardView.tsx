import { useState } from 'react';
import { Search, Trophy, Flame } from 'lucide-react';
import type { LeaderboardEntry, NavSection, UserProfile } from '../types/cricket';

interface LeaderboardViewProps {
  leaderboard: LeaderboardEntry[];
  user: UserProfile | null;
  onNavigate: (section: NavSection) => void;
}

export function LeaderboardView({ leaderboard, user, onNavigate }: LeaderboardViewProps) {
  const [query, setQuery] = useState('');

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? leaderboard.filter(
        (row) =>
          row.name.toLowerCase().includes(normalizedQuery) ||
          row.favoriteTeam.toLowerCase().includes(normalizedQuery),
      )
    : leaderboard;

  const topThree = leaderboard.slice(0, 3);

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-4xl font-bold text-white tracking-tight">
            Fan Prediction Leaderboard
          </h1>
          <p className="text-sm text-slate-300">
            Ranked strictly by virtual points earned through accurate over and ball predictions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('predictions')}
          className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer whitespace-nowrap"
        >
          Make a Prediction
        </button>
      </div>

      {/* Top 3 Podium Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        {topThree.map((entry, idx) => {
          const isLeader = idx === 0;
          const initials = entry.name
            .split(' ')
            .map((p) => p[0])
            .join('')
            .slice(0, 2)
            .toUpperCase();
          return (
            <div
              key={entry.userId}
              className={`rounded-2xl border p-5 space-y-4 ${
                isLeader
                  ? 'border-emerald-500/70 bg-gradient-to-br from-[#10262A] to-[#0F1C30]'
                  : 'border-[#223654] bg-[#0F1C30]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`font-display text-2xl font-bold tabular-nums ${
                    isLeader ? 'text-emerald-400' : 'text-slate-300'
                  }`}
                >
                  #{entry.rank}
                </span>
                <Trophy
                  className={`w-5 h-5 ${isLeader ? 'text-emerald-400' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
              </div>

              <div className="flex items-center gap-3.5">
                {entry.avatarUrl ? (
                  <img
                    src={entry.avatarUrl}
                    alt={entry.name}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 rounded-full object-cover border border-[#2A4266] shrink-0"
                  />
                ) : (
                  <div className="h-12 w-12 rounded-full bg-[#1B2F4D] text-sm font-semibold text-sky-300 flex items-center justify-center border border-[#2A4266] shrink-0">
                    {initials}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">
                    {entry.name}
                    {user && entry.userId === user.id && (
                      <span className="ml-1.5 text-xs font-normal text-emerald-400">(You)</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400">
                    Supports {entry.favoriteTeam} · {entry.accuracy}% accuracy
                  </div>
                </div>
              </div>

              <div className="flex items-baseline justify-between border-t border-[#223654]/70 pt-3 tabular-nums">
                <span className="font-display text-3xl font-bold text-white">
                  {entry.points.toLocaleString()}
                  <span className="ml-1 font-sans text-xs font-normal text-slate-400">pts</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300">
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                  {entry.streak} streak
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Search & Full Rankings Table */}
      <div className="rounded-2xl border border-[#223654] bg-[#0F1C30] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#223654] px-5 py-4">
          <h2 className="font-display text-xl font-bold text-white">All Ranked Fans</h2>
          <div className="relative w-full sm:w-64">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="leaderboard-search" className="sr-only">
              Search fans by name or team
            </label>
            <input
              id="leaderboard-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search fan or team…"
              className="w-full rounded-lg border border-[#223654] bg-[#08111F] pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left text-sm min-w-[580px]">
            <thead>
              <tr className="border-b border-[#223654] text-xs font-medium text-slate-400">
                <th className="px-5 py-3">Rank</th>
                <th className="px-4 py-3">Fan</th>
                <th className="px-4 py-3">Team</th>
                <th className="px-4 py-3 text-right">Won / Total</th>
                <th className="px-4 py-3 text-right">Accuracy</th>
                <th className="px-4 py-3 text-right">Streak</th>
                <th className="px-5 py-3 text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#223654]/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-400">
                    No fans match "{query}".
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const isSelf = user && row.userId === user.id;
                  return (
                    <tr
                      key={row.userId}
                      className={`transition-colors ${
                        isSelf ? 'bg-emerald-600/10' : 'hover:bg-[#15253D]/60'
                      }`}
                    >
                      <td className="px-5 py-3 font-mono font-semibold text-slate-300 tabular-nums">
                        #{row.rank}
                      </td>
                      <td className="px-4 py-3 font-medium text-white">
                        {row.name}
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-emerald-400">(You)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-300">{row.favoriteTeam}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                        {row.predictionsWon} / {row.predictionsTotal}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-200 tabular-nums">
                        {row.accuracy}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-amber-300 tabular-nums">
                        {row.streak}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                        {row.points.toLocaleString()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
