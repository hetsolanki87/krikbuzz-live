import { useState } from 'react';
import { ChevronDown, ChevronUp, MapPin, Trophy } from 'lucide-react';

export function ballBadgeClasses(ball) {
  if (ball.isWicket) {
    return 'bg-rose-600 text-white border-rose-400/60 shadow-sm shadow-rose-950/60';
  }
  if (ball.runsOffBat === 6) {
    return 'bg-violet-600 text-white border-violet-400/60 shadow-sm shadow-violet-950/60';
  }
  if (ball.runsOffBat === 4) {
    return 'bg-emerald-500 text-slate-950 border-emerald-300/60 font-extrabold';
  }
  if (ball.extraType) {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  }
  if (ball.totalRuns === 0) {
    return 'bg-slate-800/90 text-slate-400 border-slate-700';
  }
  return 'bg-slate-700/70 text-slate-100 border-slate-600';
}

export function Scoreboard({ scorecard, loading }) {
  const [showFullCard, setShowFullCard] = useState(false);

  if (loading && !scorecard) {
    return (
      <section
        aria-label="Loading live scoreboard"
        className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
      >
        <div className="h-4 w-48 rounded bg-slate-800" />
        <div className="mt-4 h-10 w-56 rounded bg-slate-800" />
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="h-14 rounded-xl bg-slate-800" />
          <div className="h-14 rounded-xl bg-slate-800" />
        </div>
      </section>
    );
  }

  if (!scorecard) return null;

  const { activeScore, crease, innings, target, runsNeeded, ballsRemaining, requiredRunRate, status, result } =
    scorecard;
  const inn1 = innings[0];
  const inn2 = innings[1];

  return (
    <section
      aria-label="Live Scoreboard"
      aria-live="polite"
      className="overflow-hidden rounded-2xl border border-slate-800/90 bg-gradient-to-br from-[#0c1a28] via-[#0b1622] to-[#08121c] shadow-xl shadow-black/30"
    >
      {/* Top match strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/40 px-4 py-2.5 text-xs text-slate-300">
        <div className="flex items-center gap-2 font-semibold text-slate-200">
          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
            {scorecard.format}
          </span>
          <span>{scorecard.title}</span>
          <span className="hidden text-slate-500 sm:inline">• Match #{scorecard.cycle}</span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-400">
          <MapPin className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span>{scorecard.venue}</span>
        </div>
      </div>

      {/* Main score hero */}
      <div className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span
                className="inline-block h-3 w-3 rounded-full"
                style={{ backgroundColor: activeScore.battingTeam.color || '#10b981' }}
                aria-hidden="true"
              />
              <span className="text-sm font-bold uppercase tracking-wider text-slate-300">
                {activeScore.battingTeam.name} • Innings {scorecard.currentInnings}
              </span>
            </div>

            <div className="mt-1 flex items-baseline gap-3">
              <span className="font-mono-num text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
                {activeScore.runs}/{activeScore.wickets}
              </span>
              <span className="font-mono-num text-lg font-semibold text-emerald-400 sm:text-xl">
                ({activeScore.overs}/{scorecard.maxOvers} ov)
              </span>
            </div>

            {/* Chase / Result banner */}
            {result ? (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-200">
                <Trophy className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>{result}</span>
              </div>
            ) : target !== null ? (
              <p className="mt-1.5 text-xs font-medium text-amber-300 sm:text-sm">
                Target <span className="font-mono-num font-bold">{target}</span> • Need{' '}
                <span className="font-mono-num font-bold">{runsNeeded}</span> runs off{' '}
                <span className="font-mono-num font-bold">{ballsRemaining}</span> balls
              </p>
            ) : (
              <p className="mt-1.5 text-xs text-slate-400">
                1st Innings in progress • {inn1.fours} fours, {inn1.sixes} sixes
              </p>
            )}
          </div>

          {/* Rates & Previous innings pill */}
          <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
            <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">CRR</div>
                <div className="font-mono-num text-sm font-bold text-white">
                  {activeScore.runRate.toFixed(2)}
                </div>
              </div>
              {requiredRunRate !== null && status === 'live' && (
                <div className="border-l border-slate-800 pl-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">RRR</div>
                  <div className="font-mono-num text-sm font-bold text-amber-300">
                    {requiredRunRate.toFixed(2)}
                  </div>
                </div>
              )}
              {scorecard.currentInnings === 2 && (
                <div className="border-l border-slate-800 pl-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    {inn1.battingTeam.shortName} 1st
                  </div>
                  <div className="font-mono-num text-sm font-bold text-slate-200">
                    {inn1.runs}/{inn1.wickets} ({inn1.overs})
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Crease batters & current bowler */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              At the Crease
            </div>
            {crease.strikerStats ? (
              <div className="space-y-1 text-xs sm:text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">
                    {crease.strikerStats.name}{' '}
                    <span className="text-emerald-400" aria-label="on strike">
                      *
                    </span>
                  </span>
                  <span className="font-mono-num text-slate-200">
                    <strong>{crease.strikerStats.runs}</strong>
                    <span className="text-slate-400"> ({crease.strikerStats.balls})</span>
                    <span className="ml-2 hidden text-[11px] text-slate-400 sm:inline">
                      SR {crease.strikerStats.strikeRate}
                    </span>
                  </span>
                </div>
                {crease.nonStrikerStats && (
                  <div className="flex items-center justify-between text-slate-300">
                    <span>{crease.nonStrikerStats.name}</span>
                    <span className="font-mono-num">
                      <strong>{crease.nonStrikerStats.runs}</strong>
                      <span className="text-slate-400"> ({crease.nonStrikerStats.balls})</span>
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">Waiting for opening delivery...</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Bowling &amp; Recent Balls
            </div>
            {crease.bowlerStats ? (
              <div className="flex items-center justify-between text-xs sm:text-sm">
                <span className="font-semibold text-slate-100">{crease.bowlerStats.name}</span>
                <span className="font-mono-num text-slate-200">
                  <strong>
                    {crease.bowlerStats.wickets}-{crease.bowlerStats.runs}
                  </strong>{' '}
                  <span className="text-slate-400">({crease.bowlerStats.overs} ov)</span>
                </span>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Bowler ready...</p>
            )}

            {/* Recent balls strip */}
            <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5" aria-label="Recent deliveries">
              {scorecard.recentBalls.length === 0 ? (
                <span className="text-[11px] text-slate-500">No balls bowled yet</span>
              ) : (
                scorecard.recentBalls.map((b) => (
                  <span
                    key={b.seq}
                    title={`Over ${b.over}: ${b.label}`}
                    className={`font-mono-num inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border px-1.5 text-[11px] font-bold ${ballBadgeClasses(
                      b
                    )}`}
                  >
                    {b.label}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Toggle Full Scorecard */}
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => setShowFullCard((s) => !s)}
            aria-expanded={showFullCard}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-emerald-400 transition hover:bg-emerald-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <span>{showFullCard ? 'Hide Full Scorecard' : 'Full Batting & Bowling Card'}</span>
            {showFullCard ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {showFullCard && (
          <div className="mt-3 space-y-4 border-t border-slate-800 pt-4">
            {[inn1, inn2]
              .filter((inn) => inn.legalBalls > 0 || inn.batters.length > 0)
              .map((inn) => (
                <div key={inn.innings} className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white sm:text-sm">
                      Innings {inn.innings}: {inn.battingTeam.name}
                    </h3>
                    <span className="font-mono-num text-xs font-bold text-emerald-400 sm:text-sm">
                      {inn.runs}/{inn.wickets} ({inn.overs} ov, RR {inn.runRate})
                    </span>
                  </div>

                  {/* Batting Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-800/80 text-[11px] uppercase text-slate-400">
                          <th className="py-1.5 pr-2">Batter</th>
                          <th className="py-1.5 text-right">R</th>
                          <th className="py-1.5 text-right">B</th>
                          <th className="py-1.5 text-right">4s</th>
                          <th className="py-1.5 text-right">6s</th>
                          <th className="py-1.5 text-right">SR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {inn.batters.map((b) => (
                          <tr key={b.name}>
                            <td className="py-1.5 pr-2">
                              <div className="font-medium text-slate-100">{b.name}</div>
                              <div className="text-[11px] text-slate-400">{b.dismissal}</div>
                            </td>
                            <td className="font-mono-num py-1.5 text-right font-bold text-white">{b.runs}</td>
                            <td className="font-mono-num py-1.5 text-right text-slate-300">{b.balls}</td>
                            <td className="font-mono-num py-1.5 text-right text-slate-300">{b.fours}</td>
                            <td className="font-mono-num py-1.5 text-right text-slate-300">{b.sixes}</td>
                            <td className="font-mono-num py-1.5 text-right text-slate-400">{b.strikeRate}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="text-[11px] text-slate-400">
                    Extras: <span className="font-mono-num text-slate-200">{inn.extras.total}</span> (wd{' '}
                    {inn.extras.wide}, nb {inn.extras.noball}, b {inn.extras.bye}, lb {inn.extras.legbye})
                  </div>

                  {/* Bowling Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-800/80 text-[11px] uppercase text-slate-400">
                          <th className="py-1.5 pr-2">Bowler</th>
                          <th className="py-1.5 text-right">O</th>
                          <th className="py-1.5 text-right">R</th>
                          <th className="py-1.5 text-right">W</th>
                          <th className="py-1.5 text-right">Econ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {inn.bowlers.map((bw) => (
                          <tr key={bw.name}>
                            <td className="py-1.5 pr-2 font-medium text-slate-100">{bw.name}</td>
                            <td className="font-mono-num py-1.5 text-right text-slate-300">{bw.overs}</td>
                            <td className="font-mono-num py-1.5 text-right text-slate-300">{bw.runs}</td>
                            <td className="font-mono-num py-1.5 text-right font-bold text-emerald-400">
                              {bw.wickets}
                            </td>
                            <td className="font-mono-num py-1.5 text-right text-slate-400">{bw.economy}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </section>
  );
}
