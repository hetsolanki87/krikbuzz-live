import { TrendingUp } from 'lucide-react';

export function WinProbabilityCard({ scorecard }) {
  if (!scorecard?.winProbability) return null;

  const { winProbability, momentumTimeline = [], innings } = scorecard;
  const teamA = innings[0]?.battingTeam || { shortName: 'IND', name: 'India', color: '#1d4ed8' };
  const teamB = innings[1]?.battingTeam || { shortName: 'AUS', name: 'Australia', color: '#eab308' };

  const width = 320;
  const height = 84;
  const padX = 8;
  const padY = 10;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  const points = momentumTimeline.length > 0 ? momentumTimeline : [{ seq: 0, teamAProb: 50 }];
  const coords = points.map((p, idx) => {
    const x = points.length === 1 ? padX + usableW / 2 : padX + (idx / (points.length - 1)) * usableW;
    const y = padY + ((100 - p.teamAProb) / 100) * usableH;
    return { x, y, ...p };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `M ${coords[0].x.toFixed(1)},${(padY + usableH / 2).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ') +
        ` L ${coords[coords.length - 1].x.toFixed(1)},${(padY + usableH / 2).toFixed(1)} Z`
      : '';

  return (
    <section
      aria-label="Win Probability and Momentum Tracker"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Win Probability &amp; Momentum</h2>
        </div>
        <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          {winProbability.momentumLabel}
        </span>
      </div>

      {/* Dual Win Probability Bar */}
      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
          <span className="text-sky-300">
            {teamA.shortName}{' '}
            <span className="font-mono-num text-sm text-white">{winProbability.teamA}%</span>
          </span>
          <span className="text-amber-300">
            <span className="font-mono-num text-sm text-white">{winProbability.teamB}%</span>{' '}
            {teamB.shortName}
          </span>
        </div>

        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-950 ring-1 ring-slate-800">
          <div
            className="h-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all duration-500"
            style={{ width: `${winProbability.teamA}%` }}
          />
          <div
            className="h-full bg-gradient-to-r from-amber-500 to-yellow-400 transition-all duration-500"
            style={{ width: `${winProbability.teamB}%` }}
          />
        </div>
      </div>

      {/* Momentum Curve */}
      <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/70 p-2.5">
        <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
          <span>{teamA.shortName} Momentum</span>
          <span>50% Parity</span>
          <span>{teamB.shortName}</span>
        </div>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-20 w-full overflow-visible"
          role="img"
          aria-label="Ball-by-ball win probability momentum chart"
        >
          {/* 50% Parity Midline */}
          <line
            x1={padX}
            y1={padY + usableH / 2}
            x2={width - padX}
            y2={padY + usableH / 2}
            stroke="rgba(148, 163, 184, 0.25)"
            strokeDasharray="4 4"
            strokeWidth="1"
          />

          {areaPath && <path d={areaPath} fill="rgba(56, 189, 248, 0.14)" />}

          {coords.length > 1 && (
            <polyline
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polyline}
            />
          )}

          {coords.map((c, idx) =>
            c.isWicket || idx === coords.length - 1 ? (
              <circle
                key={`${c.seq}-${idx}`}
                cx={c.x}
                cy={c.y}
                r={c.isWicket ? 3.5 : 3}
                fill={c.isWicket ? '#f43f5e' : '#34d399'}
                stroke="#07111a"
                strokeWidth="1.2"
              >
                <title>
                  {c.overDisplay ? `${c.overDisplay}: ` : ''}
                  {teamA.shortName} {c.teamAProb}% | {teamB.shortName} {100 - c.teamAProb}%
                </title>
              </circle>
            ) : null
          )}
        </svg>
      </div>
    </section>
  );
}
