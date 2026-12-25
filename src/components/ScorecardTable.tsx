import { useState } from 'react';
import type { CricketMatch } from '../types/cricket';
import { calculateEconomy, calculateRunRate, calculateStrikeRate, formatOvers } from '../utils/cricket';

interface ScorecardTableProps {
  match: CricketMatch;
}

export function ScorecardTable({ match }: ScorecardTableProps) {
  const [selectedInningsIdx, setSelectedInningsIdx] = useState(
    Math.max(0, match.innings.length - 1),
  );

  if (match.innings.length === 0) {
    return (
      <div className="rounded-xl border border-[#223654] bg-[#0F1C30]/60 p-8 text-center text-sm text-slate-400">
        Scorecard will populate once the first ball is bowled.
      </div>
    );
  }

  const innings = match.innings[Math.min(selectedInningsIdx, match.innings.length - 1)];
  const extrasTotal =
    innings.extras.wides +
    innings.extras.noBalls +
    innings.extras.byes +
    innings.extras.legByes;

  return (
    <div className="space-y-6">
      {/* Innings selector tabs */}
      {match.innings.length > 1 && (
        <div className="flex items-center gap-2 border-b border-[#223654] pb-3">
          {match.innings.map((inn, idx) => {
            const active = idx === Math.min(selectedInningsIdx, match.innings.length - 1);
            return (
              <button
                key={inn.teamCode}
                type="button"
                onClick={() => setSelectedInningsIdx(idx)}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer tabular-nums ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#15253D] text-slate-300 hover:bg-[#1B2F4D] hover:text-white'
                }`}
              >
                {inn.teamCode} {inn.runs}/{inn.wickets} ({formatOvers(inn.balls)})
              </button>
            );
          })}
        </div>
      )}

      {/* Batting scorecard */}
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <h3 className="font-display text-xl font-bold tracking-wide text-slate-100">
            {innings.teamCode} Batting
          </h3>
          <span className="font-mono text-xs text-slate-300 tabular-nums">
            Total {innings.runs}/{innings.wickets} ({formatOvers(innings.balls)} ov) · CRR{' '}
            {calculateRunRate(innings.runs, innings.balls)}
          </span>
        </div>

        <div className="overflow-x-auto scrollbar-thin rounded-xl border border-[#223654] bg-[#0F1C30]">
          <table className="w-full text-left text-sm min-w-[560px]">
            <thead>
              <tr className="border-b border-[#223654] text-xs font-medium text-slate-400">
                <th className="px-4 py-3">Batter</th>
                <th className="px-3 py-3 text-right">R</th>
                <th className="px-3 py-3 text-right">B</th>
                <th className="px-3 py-3 text-right">4s</th>
                <th className="px-3 py-3 text-right">6s</th>
                <th className="px-4 py-3 text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#223654]/60">
              {innings.batting.map((b) => (
                <tr key={b.id} className="hover:bg-[#15253D]/60 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-100">
                      {b.name}
                      {b.isOnStrike && (
                        <span className="ml-1.5 text-emerald-400" title="On strike">
                          *
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400">{b.dismissal}</div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono font-semibold text-white tabular-nums">
                    {b.runs}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                    {b.balls}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-emerald-300 tabular-nums">
                    {b.fours}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-sky-300 tabular-nums">
                    {b.sixes}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                    {calculateStrikeRate(b.runs, b.balls)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-[#223654] text-xs text-slate-300">
                <td className="px-4 py-2.5" colSpan={6}>
                  Extras: <span className="font-mono font-semibold text-white tabular-nums">{extrasTotal}</span>{' '}
                  (W {innings.extras.wides}, NB {innings.extras.noBalls}, B {innings.extras.byes}, LB{' '}
                  {innings.extras.legByes})
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Bowling scorecard */}
      <div>
        <h3 className="font-display text-xl font-bold tracking-wide text-slate-100 mb-3">
          Bowling Figures
        </h3>
        <div className="overflow-x-auto scrollbar-thin rounded-xl border border-[#223654] bg-[#0F1C30]">
          <table className="w-full text-left text-sm min-w-[520px]">
            <thead>
              <tr className="border-b border-[#223654] text-xs font-medium text-slate-400">
                <th className="px-4 py-3">Bowler</th>
                <th className="px-3 py-3 text-right">O</th>
                <th className="px-3 py-3 text-right">M</th>
                <th className="px-3 py-3 text-right">R</th>
                <th className="px-3 py-3 text-right">W</th>
                <th className="px-4 py-3 text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#223654]/60">
              {innings.bowling.map((bw) => (
                <tr key={bw.id} className="hover:bg-[#15253D]/60 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-100">
                      {bw.name}
                      {bw.isCurrent && (
                        <span className="ml-2 text-xs font-normal text-emerald-400">
                          Bowling
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400">{bw.style}</div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                    {formatOvers(bw.balls)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-400 tabular-nums">
                    {bw.maidens}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-200 tabular-nums">
                    {bw.runs}
                  </td>
                  <td className="px-3 py-3 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                    {bw.wickets}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                    {calculateEconomy(bw.runs, bw.balls)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fall of wickets */}
      {innings.fallOfWickets.length > 0 && (
        <div>
          <h3 className="font-display text-lg font-bold tracking-wide text-slate-100 mb-2">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-300 border-t border-[#223654] pt-3 tabular-nums">
            {innings.fallOfWickets.map((fw) => (
              <span key={fw.wicket}>
                <strong className="font-mono text-white">
                  {fw.score}/{fw.wicket}
                </strong>{' '}
                <span className="text-slate-400">
                  ({fw.batter}, {fw.overs})
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
