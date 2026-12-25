import { Bell, BellOff, LogIn, LogOut, Radio, Shield, Wifi, WifiOff } from 'lucide-react';

export function Header({
  user,
  wsStatus,
  isOffline,
  lastSeq,
  wicketAlertsEnabled,
  onToggleWicketAlerts,
  onOpenAuth,
  onLogout,
}) {
  const statusConfig = {
    connected: {
      label: 'LIVE',
      dot: 'bg-emerald-400',
      pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      Icon: Wifi,
    },
    connecting: {
      label: 'SYNCING',
      dot: 'bg-amber-400',
      pill: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      Icon: Wifi,
    },
    reconnecting: {
      label: 'RECONNECTING',
      dot: 'bg-amber-400',
      pill: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      Icon: Wifi,
    },
    offline: {
      label: 'OFFLINE',
      dot: 'bg-rose-400',
      pill: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      Icon: WifiOff,
    },
  };

  const current = isOffline ? statusConfig.offline : statusConfig[wsStatus] || statusConfig.connecting;
  const StatusIcon = current.Icon;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#07111a]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 shadow-lg shadow-emerald-950/50">
            <Radio className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-extrabold tracking-tight text-white sm:text-lg">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold tracking-wide ${current.pill}`}
                aria-label={`Connection status: ${current.label}`}
              >
                <span className="relative flex h-2 w-2">
                  {wsStatus === 'connected' && !isOffline && (
                    <span className="live-pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  )}
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${current.dot}`} />
                </span>
                <StatusIcon className="h-3 w-3" aria-hidden="true" />
                {current.label}
              </span>
            </div>
            <p className="hidden text-[11px] text-slate-400 sm:block">
              Ball-by-ball replay cursor: <span className="font-mono-num text-slate-300">seq #{lastSeq}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleWicketAlerts}
            aria-pressed={wicketAlertsEnabled}
            aria-label={wicketAlertsEnabled ? 'Disable wicket notifications' : 'Enable wicket notifications'}
            title={wicketAlertsEnabled ? 'Wicket alerts ON' : 'Enable wicket alerts'}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
              wicketAlertsEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {wicketAlertsEnabled ? (
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{wicketAlertsEnabled ? 'Alerts On' : 'Wicket Alerts'}</span>
          </button>

          {user ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/80 px-2.5 py-1">
              <div className="flex items-center gap-1.5">
                {user.role === 'admin' && (
                  <Shield className="h-3.5 w-3.5 text-amber-400" aria-label="Admin role" />
                )}
                <span className="max-w-[100px] truncate text-xs font-semibold text-slate-100 sm:max-w-[140px]">
                  {user.name}
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-400">
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Log out"
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-md shadow-emerald-950/50 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
