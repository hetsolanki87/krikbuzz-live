import { Crosshair } from 'lucide-react';

function polarToGroundXY(angleDeg, distancePct, cx = 100, cy = 100, maxRadius = 86) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const r = (Math.max(8, Math.min(98, distancePct)) / 100) * maxRadius;
  return {
    x: cx + Math.cos(rad) * r,
    y: cy + Math.sin(rad) * r,
  };
}

function ballColor(ball) {
  if (!ball) return '#94a3b8';
  if (ball.isWicket) return '#f43f5e';
  if (ball.runsOffBat === 6) return '#a855f7';
  if (ball.runsOffBat === 4) return '#10b981';
  if (ball.extraType) return '#f59e0b';
  return '#38bdf8';
}

export function BallImpactVisualizer({ balls }) {
  const latestBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const shotMeta = latestBall?.shotMeta;
  const recentShots = balls.slice(-8).filter((b) => b.shotMeta);

  // Striker stands near center-top of pitch (100, 88)
  const origin = { x: 100, y: 88 };
  const target = shotMeta
    ? polarToGroundXY(shotMeta.angleDeg, shotMeta.distancePct, 100, 96, 84)
    : null;

  return (
    <section
      aria-label="Ball Impact Visualizer"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Crosshair className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Ball Impact Visualizer</h2>
        </div>
        {latestBall && (
          <span className="font-mono-num rounded bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-200">
            {latestBall.overDisplay} • {latestBall.label}
          </span>
        )}
      </div>

      {!latestBall || !shotMeta ? (
        <div className="mt-3 rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
          Waiting for next delivery to plot pitch impact &amp; wagon-wheel trajectory...
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
          {/* Mini Cricket Ground SVG */}
          <div className="flex justify-center sm:col-span-6">
            <svg
              viewBox="0 0 200 200"
              className="h-44 w-44 drop-shadow-lg"
              role="img"
              aria-label={`Wagon wheel showing ${shotMeta.shotType} toward ${shotMeta.region}`}
            >
              {/* Outfield Boundary */}
              <circle cx="100" cy="100" r="90" fill="#0d3b26" stroke="#10b981" strokeWidth="2" />
              <circle
                cx="100"
                cy="100"
                r="82"
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="1"
              />
              {/* 30-yard Inner Ring */}
              <circle
                cx="100"
                cy="100"
                r="46"
                fill="#11482f"
                stroke="rgba(255,255,255,0.28)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              {/* Pitch Strip */}
              <rect
                x="93"
                y="78"
                width="14"
                height="44"
                rx="2"
                fill="#c2a378"
                stroke="#8c714c"
                strokeWidth="1"
              />
              {/* Crease lines */}
              <line x1="90" y1="84" x2="110" y2="84" stroke="#f8fafc" strokeWidth="1" />
              <line x1="90" y1="116" x2="110" y2="116" stroke="#f8fafc" strokeWidth="1" />

              {/* Previous shots faint trail */}
              {recentShots.slice(0, -1).map((b) => {
                const pt = polarToGroundXY(b.shotMeta.angleDeg, b.shotMeta.distancePct, 100, 96, 84);
                return (
                  <line
                    key={b.seq}
                    x1={origin.x}
                    y1={origin.y}
                    x2={pt.x}
                    y2={pt.y}
                    stroke={ballColor(b)}
                    strokeOpacity="0.28"
                    strokeWidth="1.5"
                  />
                );
              })}

              {/* Latest Shot Vector */}
              {target && (
                <>
                  <line
                    x1={origin.x}
                    y1={origin.y}
                    x2={target.x}
                    y2={target.y}
                    stroke={ballColor(latestBall)}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                  <circle
                    cx={target.x}
                    cy={target.y}
                    r="6"
                    fill={ballColor(latestBall)}
                    fillOpacity="0.3"
                  />
                  <circle
                    cx={target.x}
                    cy={target.y}
                    r="3.6"
                    fill={ballColor(latestBall)}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                </>
              )}
            </svg>
          </div>

          {/* Delivery & Shot Metadata */}
          <div className="space-y-2 text-xs sm:col-span-6">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Shot &amp; Zone</div>
              <div className="mt-0.5 text-sm font-bold text-white">{shotMeta.shotType}</div>
              <div className="text-emerald-300">{shotMeta.region}</div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Pitch Length</div>
                <div className="mt-0.5 font-semibold text-slate-100">{shotMeta.pitchLength}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Ball Line</div>
                <div className="mt-0.5 font-semibold text-slate-100">{shotMeta.pitchLine}</div>
              </div>
            </div>

            <div className="text-[11px] text-slate-400">
              {latestBall.bowler} → {latestBall.batter} ({latestBall.totalRuns} run
              {latestBall.totalRuns === 1 ? '' : 's'})
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
