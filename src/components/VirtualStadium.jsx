import { useEffect, useState } from 'react';
import { Flame, Sparkles, Volume2 } from 'lucide-react';
import { api } from '../api.js';

const REACTION_OPTIONS = [
  { id: 'six', label: 'Six!', emoji: '🔥', color: 'border-violet-500/40 hover:bg-violet-500/20 text-violet-200' },
  { id: 'four', label: 'Four!', emoji: '💥', color: 'border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-200' },
  { id: 'wicket', label: 'Wicket!', emoji: '⚡', color: 'border-rose-500/40 hover:bg-rose-500/20 text-rose-200' },
  { id: 'applause', label: 'Cheer', emoji: '👏', color: 'border-amber-500/40 hover:bg-amber-500/20 text-amber-200' },
];

export function VirtualStadium({ matchId, crowdEnergy, lastReaction }) {
  const [sending, setSending] = useState(null);
  const [floating, setFloating] = useState([]);

  useEffect(() => {
    if (!lastReaction?.id) return;
    setFloating((prev) => [...prev.slice(-4), lastReaction]);
    const timer = setTimeout(() => {
      setFloating((prev) => prev.filter((item) => item.id !== lastReaction.id));
    }, 2200);
    return () => clearTimeout(timer);
  }, [lastReaction]);

  async function handleReact(type) {
    setSending(type);
    try {
      await api.sendReaction(matchId, type);
    } catch {
      // Non-fatal UI reaction error
    } finally {
      setSending(null);
    }
  }

  const energy = crowdEnergy?.energy ?? 20;
  const atmosphere = crowdEnergy?.atmosphere ?? 'Calm';
  const totals = crowdEnergy?.totals ?? { six: 0, four: 0, wicket: 0, applause: 0 };

  const atmosphereStyles =
    energy >= 80
      ? {
          card: 'border-rose-500/50 bg-gradient-to-br from-rose-950/40 via-amber-950/20 to-slate-900/90 shadow-lg shadow-rose-950/30',
          bar: 'from-emerald-400 via-amber-400 to-rose-500',
          badge: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
        }
      : energy >= 58
        ? {
            card: 'border-amber-500/40 bg-gradient-to-br from-amber-950/30 to-slate-900/90',
            bar: 'from-emerald-400 to-amber-400',
            badge: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
          }
        : energy >= 36
          ? {
              card: 'border-emerald-500/35 bg-gradient-to-br from-emerald-950/25 to-slate-900/90',
              bar: 'from-sky-400 to-emerald-400',
              badge: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30',
            }
          : {
              card: 'border-slate-800 bg-slate-900/70',
              bar: 'from-slate-500 to-emerald-500',
              badge: 'bg-slate-800 text-slate-300 border-slate-700',
            };

  return (
    <section
      aria-label="Virtual Stadium Crowd Energy"
      className={`relative overflow-hidden rounded-2xl border p-4 transition-colors duration-500 ${atmosphereStyles.card}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Virtual Stadium</h2>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${atmosphereStyles.badge}`}
        >
          <Flame className="h-3 w-3" aria-hidden="true" />
          {atmosphere} ({energy}%)
        </span>
      </div>

      {/* Crowd Energy Meter Bar */}
      <div className="mt-3">
        <div
          role="progressbar"
          aria-valuenow={energy}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Crowd energy meter"
          className="h-2.5 w-full overflow-hidden rounded-full bg-slate-950/80 ring-1 ring-slate-800"
        >
          <div
            className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${atmosphereStyles.bar}`}
            style={{ width: `${energy}%` }}
          />
        </div>
      </div>

      {/* Live floating reaction ticker */}
      {floating.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" aria-live="polite">
          {floating.map((f) => {
            const meta = REACTION_OPTIONS.find((r) => r.id === f.type);
            return (
              <span
                key={f.id}
                className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-100"
              >
                <span>{meta?.emoji || '🎉'}</span>
                <span>{f.userName}</span>
              </span>
            );
          })}
        </div>
      )}

      {/* One-tap Crowd Reactions */}
      <div className="mt-3 grid grid-cols-4 gap-2">
        {REACTION_OPTIONS.map((btn) => (
          <button
            key={btn.id}
            type="button"
            disabled={sending === btn.id}
            onClick={() => handleReact(btn.id)}
            className={`flex flex-col items-center justify-center rounded-xl border bg-slate-950/60 px-2 py-2 text-xs font-semibold transition active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${btn.color}`}
          >
            <span className="text-base leading-none">{btn.emoji}</span>
            <span className="mt-1 text-[11px]">{btn.label}</span>
            <span className="font-mono-num text-[10px] opacity-70">{totals[btn.id] ?? 0}</span>
          </button>
        ))}
      </div>

      <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
        <Sparkles className="h-3 w-3 text-emerald-400" aria-hidden="true" />
        <span>Live stadium atmosphere reacts to fan cheers, boundaries, and wickets.</span>
      </p>
    </section>
  );
}
