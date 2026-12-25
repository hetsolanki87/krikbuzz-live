import { Sparkles, Zap } from 'lucide-react';
import { ballBadgeClasses } from './Scoreboard.jsx';

export function BallFeed({ balls, summaries, loading, replayedCount }) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="space-y-4">
      {/* G2 Innings Summary Cards (3 highlights) */}
      {summaries.length > 0 && (
        <div className="space-y-2.5">
          {summaries.map((s) => (
            <article
              key={`${s.cycle}-${s.innings}`}
              aria-label={`Innings ${s.innings} AI summary`}
              className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/40 to-slate-900/90 p-4"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Innings {s.innings} Summary &amp; Highlights</span>
              </div>
              <p className="mt-1.5 text-sm font-medium text-white">{s.summary}</p>
              <ul className="mt-2.5 space-y-1.5 text-xs text-slate-300">
                {s.highlights.map((h, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      {replayedCount > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
          <Zap className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
          <span>Synced {replayedCount} missed ball{replayedCount === 1 ? '' : 's'} cleanly on reconnect.</span>
        </div>
      )}

      {loading && ordered.length === 0 ? (
        <div className="space-y-2.5" aria-label="Loading ball feed">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-16 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          ))}
        </div>
      ) : ordered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
          <p className="text-sm font-medium text-slate-300">Waiting for the first delivery...</p>
          <p className="mt-1 text-xs text-slate-500">Live balls appear here automatically every ~2.5 seconds.</p>
        </div>
      ) : (
        <ol className="space-y-2.5" aria-label="Ball by ball commentary feed" aria-live="polite">
          {ordered.map((ball) => (
            <li
              key={ball.seq}
              className={`rounded-2xl border p-3.5 transition ${
                ball.isWicket
                  ? 'border-rose-500/40 bg-rose-950/20'
                  : ball.runsOffBat >= 4
                    ? 'border-emerald-500/30 bg-emerald-950/15'
                    : 'border-slate-800/80 bg-slate-900/60'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="flex flex-col items-center gap-1 pt-0.5">
                  <span
                    className={`font-mono-num inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-1.5 text-xs font-bold ${ballBadgeClasses(
                      ball
                    )}`}
                  >
                    {ball.label}
                  </span>
                  <span className="font-mono-num text-[10px] font-medium text-slate-400">
                    {ball.overDisplay}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-200">
                      Inn {ball.innings} • {ball.bowler} to {ball.batter}
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-500">seq #{ball.seq}</span>
                  </div>

                  {ball.commentary ? (
                    <p className="mt-1 text-sm leading-relaxed text-slate-200">{ball.commentary}</p>
                  ) : (
                    <p className="mt-1 text-xs italic text-slate-400">Generating AI commentary...</p>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
