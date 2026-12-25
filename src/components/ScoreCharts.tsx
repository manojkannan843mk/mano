import type { Innings, TeamInfo } from '../types/cricket';

interface ManhattanChartProps {
  innings: Innings;
  teamLabel: string;
}

export function ManhattanChart({ innings, teamLabel }: ManhattanChartProps) {
  const overs = innings.overSummaries;
  if (overs.length === 0) {
    return (
      <div className="text-sm text-slate-400 py-8 text-center">
        Over-by-over scoring chart will appear once play starts.
      </div>
    );
  }

  const maxRuns = Math.max(12, ...overs.map((o) => o.runs));
  const chartHeight = 140;
  const topOffset = 30;
  const barGap = 4;
  const barWidth = Math.max(14, Math.min(28, Math.floor(540 / overs.length) - barGap));
  const svgWidth = Math.max(460, overs.length * (barWidth + barGap) + 28);

  return (
    <div className="w-full overflow-x-auto scrollbar-thin pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 mb-3">
        <span>{teamLabel} · Runs per over</span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" aria-hidden="true" />
            12+ runs
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" aria-hidden="true" />
            Standard
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500" aria-hidden="true" />
            Wicket
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${svgWidth} ${chartHeight + topOffset + 24}`}
        className="w-full min-w-[420px] h-auto"
        role="img"
        aria-label={`Runs per over bar chart for ${teamLabel}`}
      >
        {/* Horizontal guide lines */}
        {[0.25, 0.5, 0.75, 1].map((frac) => {
          const y = chartHeight - frac * chartHeight + topOffset;
          return (
            <line
              key={frac}
              x1={0}
              x2={svgWidth}
              y1={y}
              y2={y}
              stroke="#223654"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          );
        })}

        {overs.map((over, idx) => {
          const h = Math.max(4, (over.runs / maxRuns) * (chartHeight - 10));
          const x = idx * (barWidth + barGap) + 10;
          const y = chartHeight - h + topOffset;
          const isBig = over.runs >= 12;
          const barColor = isBig ? '#22C55E' : '#2563EB';
          return (
            <g key={over.overNumber}>
              <title>{`Over ${over.overNumber}: ${over.runs} runs, ${over.wickets} wkt (${over.bowler})`}</title>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={h}
                rx={3}
                fill={barColor}
                fillOpacity={isBig ? 0.92 : 0.78}
              />
              {over.runs > 0 && (
                <text
                  x={x + barWidth / 2}
                  y={y - 5}
                  textAnchor="middle"
                  fontSize="9"
                  fill="#CBD5E1"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {over.runs}
                </text>
              )}
              {over.wickets > 0 && (
                <circle
                  cx={x + barWidth / 2}
                  cy={Math.max(8, y - 21)}
                  r="4"
                  fill="#EF4444"
                />
              )}
              <text
                x={x + barWidth / 2}
                y={chartHeight + topOffset + 16}
                textAnchor="middle"
                fontSize="9"
                fill="#94A3B8"
                fontFamily="IBM Plex Mono, monospace"
              >
                {over.overNumber}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

interface WinProbabilityBarProps {
  battingTeam: TeamInfo;
  bowlingTeam: TeamInfo;
  battingWinPct: number;
  bowlingWinPct: number;
}

export function WinProbabilityBar({
  battingTeam,
  bowlingTeam,
  battingWinPct,
  bowlingWinPct,
}: WinProbabilityBarProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-slate-200">
          {battingTeam.shortName}{' '}
          <span className="font-mono font-semibold text-emerald-400 tabular-nums">
            {battingWinPct}%
          </span>
        </span>
        <span className="text-slate-400">Win estimate</span>
        <span className="font-medium text-slate-200">
          <span className="font-mono font-semibold text-sky-400 tabular-nums">
            {bowlingWinPct}%
          </span>{' '}
          {bowlingTeam.shortName}
        </span>
      </div>
      <div
        className="h-2.5 w-full overflow-hidden rounded-full bg-[#15253D] flex"
        role="progressbar"
        aria-label={`${battingTeam.name} win probability ${battingWinPct}%`}
        aria-valuenow={battingWinPct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full bg-emerald-500 transition-all duration-300"
          style={{ width: `${battingWinPct}%` }}
        />
        <div
          className="h-full bg-sky-500/80 transition-all duration-300"
          style={{ width: `${bowlingWinPct}%` }}
        />
      </div>
    </div>
  );
}
