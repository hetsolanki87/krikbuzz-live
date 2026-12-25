import { useEffect, useState } from 'react';
import { Award, CheckCircle2, Lock, Target, Trophy } from 'lucide-react';
import { api } from '../api.js';

const BUCKETS = [
  { id: '0-5', label: '0–5 runs', hint: 'Tight / wickets' },
  { id: '6-10', label: '6–10 runs', hint: 'Steady over' },
  { id: '11+', label: '11+ runs', hint: 'Big hitting' },
];

export function Predictions({ matchId, scorecard, leaderboard, user, onOpenAuth }) {
  const [myPredictions, setMyPredictions] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const targetInnings = scorecard?.currentInnings ?? 1;
  const targetOver = scorecard?.nextPredictableOver ?? null;

  useEffect(() => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(matchId)
      .then((res) => setMyPredictions(res.predictions || []))
      .catch(() => {});
  }, [matchId, user, scorecard?.cycle, scorecard?.activeScore?.legalBalls, leaderboard]);

  const existingForTarget = targetOver
    ? myPredictions.find(
        (p) => Number(p.innings) === Number(targetInnings) && Number(p.over) === Number(targetOver)
      )
    : null;

  async function handlePredict(bucket) {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!targetOver) return;

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.placePrediction(matchId, {
        innings: targetInnings,
        over: targetOver,
        bucket,
      });
      setMyPredictions((prev) => [...prev, res.prediction]);
      setSuccessMsg(`Locked in "${bucket}" for Innings ${targetInnings}, Over ${targetOver}!`);
    } catch (err) {
      setError(err.message || 'Could not place prediction.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <section
        aria-label="Over Run Predictions"
        className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-bold text-white">Predict Next Over Runs</h2>
          </div>
          <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
            Exact: 10 pts • Adjacent: 3 pts
          </span>
        </div>

        {!targetOver || scorecard?.status === 'completed' ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            <Lock className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>
              {scorecard?.status === 'completed'
                ? 'Match finished — predictions open automatically when the next cycle starts.'
                : 'Final over of the innings is underway and locked.'}
            </span>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-xs text-slate-300">
              Open window:{' '}
              <strong className="text-emerald-300">
                Innings {targetInnings} • Over {targetOver}
              </strong>{' '}
              <span className="text-slate-400">(locks on first ball of Over {targetOver})</span>
            </p>

            {existingForTarget ? (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>
                  Your pick for Over {targetOver} is locked: <strong>{existingForTarget.bucket}</strong>
                </span>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {BUCKETS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => handlePredict(b.id)}
                    className="group rounded-xl border border-slate-700/80 bg-slate-950/70 p-3 text-left transition hover:border-emerald-400/60 hover:bg-emerald-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50"
                  >
                    <div className="font-mono-num text-sm font-extrabold text-white group-hover:text-emerald-300">
                      {b.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{b.hint}</div>
                  </button>
                ))}
              </div>
            )}

            {!user && (
              <p className="mt-2 text-[11px] text-slate-400">
                Sign in as a fan to lock predictions and climb the live leaderboard.
              </p>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="mt-2.5 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs text-rose-300">
            {error}
          </p>
        )}
        {successMsg && (
          <p className="mt-2.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs text-emerald-300">
            {successMsg}
          </p>
        )}

        {/* User's current cycle predictions */}
        {myPredictions.length > 0 && (
          <div className="mt-4 border-t border-slate-800 pt-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Your Predictions (Match #{scorecard?.cycle})
            </h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {myPredictions.map((p) => (
                <div
                  key={p.id}
                  className={`rounded-lg border px-2.5 py-1 text-xs ${
                    p.status === 'scored'
                      ? p.points > 0
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : 'border-slate-700 bg-slate-800/70 text-slate-400'
                      : 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                  }`}
                >
                  <span className="font-mono-num">
                    I{p.innings}·O{p.over}: <strong>{p.bucket}</strong>
                  </span>
                  {p.status === 'scored' ? (
                    <span className="ml-1.5 font-mono-num font-bold">
                      +{p.points}pts ({p.actual_runs}r)
                    </span>
                  ) : (
                    <span className="ml-1.5 text-[10px] uppercase opacity-75">pending</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Live Leaderboard */}
      <section
        aria-label="Live Predictions Leaderboard"
        className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 className="text-sm font-bold text-white">Live Fan Leaderboard</h2>
          </div>
          <span className="text-[11px] text-slate-400">Updated every over</span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-400">
            No predictions placed yet. Make the first call to lead the board!
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 pr-2">Fan</th>
                  <th className="py-2 text-right">Exact</th>
                  <th className="py-2 text-right">Adj</th>
                  <th className="py-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {leaderboard.map((row) => {
                  const isMe = user && row.userId === user.id;
                  return (
                    <tr key={row.userId} className={isMe ? 'bg-emerald-500/10' : ''}>
                      <td className="font-mono-num py-2 pr-2 font-bold text-slate-300">
                        {row.rank === 1 ? (
                          <Award className="inline h-4 w-4 text-amber-400" aria-label="1st place" />
                        ) : (
                          row.rank
                        )}
                      </td>
                      <td className="py-2 pr-2 font-medium text-white">
                        {row.name}
                        {isMe && (
                          <span className="ml-1.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            you
                          </span>
                        )}
                      </td>
                      <td className="font-mono-num py-2 text-right text-slate-300">{row.exactHits}</td>
                      <td className="font-mono-num py-2 text-right text-slate-400">{row.adjacentHits}</td>
                      <td className="font-mono-num py-2 text-right font-extrabold text-emerald-400">
                        {row.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
