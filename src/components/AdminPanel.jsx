import { useState } from 'react';
import { FastForward, RotateCcw, Shield } from 'lucide-react';
import { api } from '../api.js';

export function AdminPanel({ matchId }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  async function trigger(options, label) {
    setBusy(true);
    setNote(null);
    try {
      await api.simulate(matchId, options);
      setNote(`Simulated: ${label}`);
    } catch (err) {
      setNote(err.message || 'Simulation failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Admin Match Controls"
      className="rounded-2xl border border-amber-500/30 bg-amber-950/15 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
          <Shield className="h-4 w-4" aria-hidden="true" />
          <span>Admin Simulator Controls</span>
        </div>
        {note && <span className="text-[11px] text-amber-200">{note}</span>}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {[
          { label: 'Next Ball', opts: { count: 1 } },
          { label: 'Four (4)', opts: { outcome: '4' } },
          { label: 'Six (6)', opts: { outcome: '6' } },
          { label: 'Wicket (W)', opts: { outcome: 'W' } },
          { label: 'Wide', opts: { outcome: 'wide' } },
          { label: 'Full Over', opts: { completeOver: true } },
        ].map((btn) => (
          <button
            key={btn.label}
            type="button"
            disabled={busy}
            onClick={() => trigger(btn.opts, btn.label)}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-slate-900/90 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
          >
            <FastForward className="h-3 w-3" aria-hidden="true" />
            {btn.label}
          </button>
        ))}

        <button
          type="button"
          disabled={busy}
          onClick={() => trigger({ reset: true }, 'New Match Cycle')}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          New Cycle
        </button>
      </div>
    </section>
  );
}
