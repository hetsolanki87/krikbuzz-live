import { useCallback, useEffect, useState } from 'react';
import { Activity, Bot, MessageSquare, Radio, Target, WifiOff } from 'lucide-react';
import { api, getStoredToken, getStoredUser, storeAuth } from './api.js';
import { useMatchStream } from './hooks/useMatchStream.js';
import { Header } from './components/Header.jsx';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { Predictions } from './components/Predictions.jsx';
import { FanChat } from './components/FanChat.jsx';
import { AskMatch } from './components/AskMatch.jsx';
import { AuthModal } from './components/AuthModal.jsx';
import { AdminPanel } from './components/AdminPanel.jsx';
import { VirtualStadium } from './components/VirtualStadium.jsx';
import { WinProbabilityCard } from './components/WinProbabilityCard.jsx';
import { BallImpactVisualizer } from './components/BallImpactVisualizer.jsx';

const TABS = [
  { id: 'feed', label: 'Live', Icon: Radio },
  { id: 'predict', label: 'Predict', Icon: Target },
  { id: 'chat', label: 'Chat', Icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', Icon: Bot },
];

export default function App() {
  const [matchId] = useState('demo');
  const [user, setUser] = useState(() => getStoredUser());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('feed');
  const [desktopRightTab, setDesktopRightTab] = useState('predict');
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(false);
  const [wicketToast, setWicketToast] = useState(null);

  // Verify stored token on startup
  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    api
      .me()
      .then((res) => {
        if (res.user) {
          setUser(res.user);
          storeAuth(token, res.user);
        }
      })
      .catch(() => {
        storeAuth(null, null);
        setUser(null);
      });
  }, []);

  const handleWicketEvent = useCallback(
    (ball) => {
      const msg = `WICKET! ${ball.dismissedPlayer || ball.batter} out (${ball.wicketType || 'out'}) off ${ball.bowler} at ${ball.overDisplay}!`;
      setWicketToast(msg);
      setTimeout(() => setWicketToast(null), 5000);

      if (
        wicketAlertsEnabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification('Krikbuzz Live — WICKET!', {
            body: msg,
            icon: '/icon-192.svg',
            tag: `wicket-${ball.seq}`,
          });
        } catch {
          // Ignore notification errors in restricted contexts
        }
      }
    },
    [wicketAlertsEnabled]
  );

  const {
    loading,
    error,
    wsStatus,
    isOffline,
    scorecard,
    balls,
    summaries,
    leaderboard,
    chatMessages,
    crowdEnergy,
    lastReaction,
    lastSeq,
    replayedCount,
  } = useMatchStream({ matchId, onWicket: handleWicketEvent });

  async function handleToggleWicketAlerts() {
    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false);
      return;
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') return;
      } else if (Notification.permission === 'denied') {
        return;
      }
    }
    setWicketAlertsEnabled(true);
  }

  function handleAuthSuccess(token, loggedInUser) {
    storeAuth(token, loggedInUser);
    setUser(loggedInUser);
  }

  function handleLogout() {
    storeAuth(null, null);
    setUser(null);
  }

  return (
    <div className="min-h-screen bg-[#07111a] pb-20 text-slate-100 lg:pb-8">
      <Header
        user={user}
        wsStatus={wsStatus}
        isOffline={isOffline}
        lastSeq={lastSeq}
        wicketAlertsEnabled={wicketAlertsEnabled}
        onToggleWicketAlerts={handleToggleWicketAlerts}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
      />

      <main className="mx-auto max-w-7xl space-y-4 px-3 pt-4 sm:px-6">
        {/* Offline or API Error Banner */}
        {(isOffline || error) && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-200"
          >
            <WifiOff className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>{error || 'You are offline. Viewing cached live scorecard.'}</span>
          </div>
        )}

        {/* Wicket Banner Toast */}
        {wicketToast && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/50 bg-rose-600/20 px-4 py-2.5 text-xs font-bold text-rose-100 shadow-lg shadow-rose-950/50 sm:text-sm"
          >
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{wicketToast}</span>
            </div>
          </div>
        )}

        {/* Always-visible Scoreboard */}
        <Scoreboard scorecard={scorecard} loading={loading} />

        {/* Admin controls when signed in as admin */}
        {user?.role === 'admin' && <AdminPanel matchId={matchId} />}

        {/* Unique Match-Day Intelligence Row: Win Probability + Virtual Stadium */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <WinProbabilityCard scorecard={scorecard} />
          </div>
          <div className="lg:col-span-5">
            <VirtualStadium
              matchId={matchId}
              crowdEnergy={crowdEnergy}
              lastReaction={lastReaction}
            />
          </div>
        </div>

        {/* Desktop 2-column Match Centre / Mobile Tabbed Views */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left column: Ball Impact Visualizer + Ball-by-Ball Commentary */}
          <div className={`${activeTab === 'feed' ? 'block' : 'hidden'} space-y-4 lg:col-span-7 lg:block`}>
            <BallImpactVisualizer balls={balls} />
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                Ball-by-Ball Commentary
              </h2>
              <span className="font-mono-num text-xs text-slate-400">
                {balls.length} deliveries loaded
              </span>
            </div>
            <BallFeed
              balls={balls}
              summaries={summaries}
              loading={loading}
              replayedCount={replayedCount}
            />
          </div>

          {/* Right column: Interactive Hub (desktop tabs + mobile individual tabs) */}
          <div className="lg:col-span-5">
            {/* Desktop right-panel switcher */}
            <div
              role="tablist"
              aria-label="Interactive match features"
              className="mb-3 hidden grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-900/80 p-1 lg:grid"
            >
              {[
                { id: 'predict', label: 'Predict & Board', Icon: Target },
                { id: 'chat', label: 'Fan Chat', Icon: MessageSquare },
                { id: 'ask', label: 'Ask Match', Icon: Bot },
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  aria-selected={desktopRightTab === id}
                  onClick={() => setDesktopRightTab(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    desktopRightTab === id
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Predict Tab */}
            <div
              className={`${activeTab === 'predict' ? 'block' : 'hidden'} ${
                desktopRightTab === 'predict' ? 'lg:block' : 'lg:hidden'
              }`}
            >
              <Predictions
                matchId={matchId}
                scorecard={scorecard}
                leaderboard={leaderboard}
                user={user}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            </div>

            {/* Chat Tab */}
            <div
              className={`${activeTab === 'chat' ? 'block' : 'hidden'} ${
                desktopRightTab === 'chat' ? 'lg:block' : 'lg:hidden'
              }`}
            >
              <FanChat
                matchId={matchId}
                messages={chatMessages}
                user={user}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            </div>

            {/* Ask AI Tab */}
            <div
              className={`${activeTab === 'ask' ? 'block' : 'hidden'} ${
                desktopRightTab === 'ask' ? 'lg:block' : 'lg:hidden'
              }`}
            >
              <AskMatch matchId={matchId} />
            </div>
          </div>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile match navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-800 bg-[#07111a]/95 backdrop-blur-md lg:hidden"
      >
        <div className="grid grid-cols-4">
          {TABS.map(({ id, label, Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={selected ? 'page' : undefined}
                className={`flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ${
                  selected ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
