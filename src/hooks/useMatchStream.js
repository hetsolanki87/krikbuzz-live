import { useEffect, useRef, useState, useCallback } from 'react';
import { api } from '../api.js';

function cacheKey(matchId) {
  return `krikbuzz_offline_snapshot_${matchId}`;
}

function saveOfflineSnapshot(matchId, snapshot) {
  try {
    localStorage.setItem(cacheKey(matchId), JSON.stringify(snapshot));
  } catch {
    // Ignore quota errors
  }
}

function loadOfflineSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(cacheKey(matchId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function useMatchStream({ matchId = 'demo', onWicket }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [wsStatus, setWsStatus] = useState('connecting'); // connecting | connected | reconnecting | offline
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [crowdEnergy, setCrowdEnergy] = useState({
    energy: 24,
    atmosphere: 'Calm',
    recentCounts: { six: 0, four: 0, wicket: 0, applause: 0 },
    totals: { six: 0, four: 0, wicket: 0, applause: 0 },
  });
  const [lastReaction, setLastReaction] = useState(null);
  const [lastSeq, setLastSeq] = useState(0);
  const [replayedCount, setReplayedCount] = useState(0);

  const lastSeqRef = useRef(0);
  const cycleRef = useRef(null);
  const onWicketRef = useRef(onWicket);
  onWicketRef.current = onWicket;

  const refreshAuxiliary = useCallback(async () => {
    try {
      const [matchRes, chatRes, reactRes] = await Promise.all([
        api.getMatch(matchId),
        api.getChat(matchId),
        api.getReactions(matchId).catch(() => null),
      ]);
      setScorecard(matchRes.scorecard);
      cycleRef.current = matchRes.scorecard?.cycle ?? null;
      setSummaries(matchRes.summaries || []);
      setLeaderboard(matchRes.leaderboard || []);
      setChatMessages(chatRes.messages || []);
      if (reactRes?.crowdEnergy) setCrowdEnergy(reactRes.crowdEnergy);
      saveOfflineSnapshot(matchId, {
        scorecard: matchRes.scorecard,
        summaries: matchRes.summaries || [],
        leaderboard: matchRes.leaderboard || [],
      });
      setError(null);
    } catch (err) {
      const cached = loadOfflineSnapshot(matchId);
      if (cached?.scorecard) {
        setScorecard(cached.scorecard);
        setSummaries(cached.summaries || []);
        setLeaderboard(cached.leaderboard || []);
        setError('Offline mode — showing last cached scorecard.');
      } else {
        setError(err.message || 'Unable to load match data.');
      }
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => {
      setIsOffline(true);
      setWsStatus('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let closed = false;
    let ws = null;
    let reconnectTimer = null;
    let attempt = 0;

    refreshAuxiliary();

    function connect() {
      if (closed) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setWsStatus('offline');
        reconnectTimer = setTimeout(connect, 2000);
        return;
      }

      setWsStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(
        matchId
      )}&since=${lastSeqRef.current}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        if (closed) return;
        attempt = 0;
        setWsStatus('connected');
        setError(null);
      };

      ws.onmessage = (evt) => {
        if (closed) return;
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }

        if (msg.type === 'ball') {
          if (msg.seq <= lastSeqRef.current) return;
          lastSeqRef.current = msg.seq;
          setLastSeq(msg.seq);

          if (cycleRef.current !== null && msg.cycle !== cycleRef.current) {
            cycleRef.current = msg.cycle;
            setBalls([msg]);
            setSummaries([]);
          } else {
            cycleRef.current = msg.cycle;
            setBalls((prev) => {
              if (prev.some((b) => b.seq === msg.seq)) return prev;
              // Keep current cycle balls ordered newest-last internally
              const filtered = prev.filter((b) => b.cycle === msg.cycle);
              return [...filtered, msg].slice(-120);
            });
          }

          if (msg.scorecard) {
            setScorecard(msg.scorecard);
            saveOfflineSnapshot(matchId, { scorecard: msg.scorecard });
          }
          if (msg.crowdEnergy) {
            setCrowdEnergy(msg.crowdEnergy);
          }

          if (msg.isWicket && onWicketRef.current) {
            onWicketRef.current(msg);
          }
          return;
        }

        if (msg.type === 'sync') {
          if (msg.lastSeq > lastSeqRef.current) {
            lastSeqRef.current = msg.lastSeq;
            setLastSeq(msg.lastSeq);
          }
          if (msg.replayedCount > 0) {
            setReplayedCount(msg.replayedCount);
          }
          if (msg.scorecard) {
            cycleRef.current = msg.scorecard.cycle;
            setScorecard(msg.scorecard);
            saveOfflineSnapshot(matchId, {
              scorecard: msg.scorecard,
              summaries: msg.summaries || [],
              leaderboard: msg.leaderboard || [],
            });
          }
          if (msg.summaries) setSummaries(msg.summaries);
          if (msg.leaderboard) setLeaderboard(msg.leaderboard);
          if (msg.crowdEnergy) setCrowdEnergy(msg.crowdEnergy);
          setLoading(false);
          return;
        }

        if (msg.type === 'crowd_energy') {
          if (msg.crowdEnergy) setCrowdEnergy(msg.crowdEnergy);
          if (msg.reaction) setLastReaction(msg.reaction);
          return;
        }

        if (msg.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b))
          );
          return;
        }

        if (msg.type === 'chat') {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            return [...prev, msg].slice(-80);
          });
          return;
        }

        if (msg.type === 'leaderboard') {
          if (msg.leaderboard) setLeaderboard(msg.leaderboard);
          return;
        }

        if (msg.type === 'innings_summary') {
          setSummaries((prev) => {
            if (prev.some((s) => s.innings === msg.innings && s.cycle === msg.cycle)) {
              return prev;
            }
            return [...prev, msg].sort((a, b) => a.innings - b.innings);
          });
          return;
        }

        if (msg.type === 'cycle_reset') {
          cycleRef.current = msg.cycle;
          setBalls([]);
          setSummaries([]);
          if (msg.scorecard) setScorecard(msg.scorecard);
        }
      };

      ws.onclose = () => {
        if (closed) return;
        attempt += 1;
        setWsStatus(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(5000, 500 * Math.pow(1.6, Math.min(attempt, 6)));
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      };
    }

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [matchId, refreshAuxiliary]);

  return {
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
    setChatMessages,
    refreshAuxiliary,
  };
}
