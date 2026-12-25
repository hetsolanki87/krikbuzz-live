import { WebSocketServer, WebSocket } from 'ws';

/**
 * WebSocket hub handling /ws?matchId=<id>&since=<seq>
 *
 * Guarantees gap-free, strictly ordered delivery on connect & reconnect:
 * 1. Subscribes to live pub/sub events into a temporary per-socket buffer first.
 * 2. Replays every persisted ball with seq > since in ascending order.
 * 3. Sends a sync snapshot (scorecard + summaries) at lastSentSeq.
 * 4. Drains buffered live events (deduplicating anything <= lastSentSeq) and switches to live streaming.
 */
export function createWsHub({ server, pubsub, matchService }) {
  const wss = new WebSocketServer({ noServer: true });

  // matchId -> Set<clientState>
  const rooms = new Map();

  function addClientToRoom(matchId, clientState) {
    let set = rooms.get(matchId);
    if (!set) {
      set = new Set();
      rooms.set(matchId, set);
      // Subscribe this hub room to the pubsub bus (local + Redis)
      const unsubscribe = pubsub.subscribe(matchId, (event) => {
        broadcastToRoom(matchId, event);
      });
      set._unsubscribe = unsubscribe;
    }
    set.add(clientState);
  }

  function removeClientFromRoom(matchId, clientState) {
    const set = rooms.get(matchId);
    if (!set) return;
    set.delete(clientState);
    if (set.size === 0) {
      if (set._unsubscribe) set._unsubscribe();
      rooms.delete(matchId);
    }
  }

  function safeSend(ws, rawPayload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(rawPayload);
    }
  }

  function deliverEventToClient(clientState, event, preSerialized) {
    if (event.type === 'ball') {
      if (event.seq <= clientState.lastSentSeq) {
        return; // Deduplicate already replayed ball
      }
      clientState.lastSentSeq = event.seq;
    }
    safeSend(clientState.ws, preSerialized || JSON.stringify(event));
  }

  function broadcastToRoom(matchId, event) {
    const set = rooms.get(matchId);
    if (!set || set.size === 0) return;

    // Serialize once for all connected clients (critical for fast fan-out)
    const serialized = JSON.stringify(event);
    for (const clientState of set) {
      if (clientState.ws.readyState !== WebSocket.OPEN) continue;
      if (clientState.replaying) {
        clientState.buffer.push({ event, serialized });
      } else {
        deliverEventToClient(clientState, event, serialized);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const matchId = url.searchParams.get('matchId') || 'demo';
    const rawSince = url.searchParams.get('since');
    const sinceSeq = rawSince !== null ? Math.max(0, Number.parseInt(rawSince, 10) || 0) : 0;

    const match = matchService.getMatch(matchId);
    if (!match) {
      ws.send(JSON.stringify({ type: 'error', error: `Match '${matchId}' not found` }));
      ws.close(1008, 'Match not found');
      return;
    }

    const clientState = {
      ws,
      matchId,
      lastSentSeq: sinceSeq,
      replaying: true,
      buffer: [],
      isAlive: true,
    };

    addClientToRoom(matchId, clientState);

    ws.on('pong', () => {
      clientState.isAlive = true;
    });

    ws.on('close', () => {
      removeClientFromRoom(matchId, clientState);
    });

    ws.on('error', () => {
      removeClientFromRoom(matchId, clientState);
    });

    // Step 1: Replay all missed balls strictly in ascending seq order
    const missedBalls = matchService.getBallsSince(matchId, sinceSeq);
    for (const ball of missedBalls) {
      if (ws.readyState !== WebSocket.OPEN) break;
      if (ball.seq > clientState.lastSentSeq) {
        ws.send(JSON.stringify({ type: 'ball', ...ball }));
        clientState.lastSentSeq = ball.seq;
      }
    }

    // Step 2: Send current scorecard & summaries sync frame
    if (ws.readyState === WebSocket.OPEN) {
      const snapshot = matchService.getMatchSnapshot(matchId);
      ws.send(
        JSON.stringify({
          type: 'sync',
          matchId,
          since: sinceSeq,
          replayedCount: missedBalls.length,
          lastSeq: clientState.lastSentSeq,
          scorecard: snapshot.scorecard,
          summaries: snapshot.summaries,
          leaderboard: snapshot.leaderboard,
          crowdEnergy: matchService.getCrowdEnergy(matchId),
        })
      );
    }

    // Step 3: Drain any live events buffered during replay, then switch to live mode
    clientState.replaying = false;
    for (const item of clientState.buffer) {
      deliverEventToClient(clientState, item.event, item.serialized);
    }
    clientState.buffer = [];
  });

  // Handle HTTP upgrade ONLY for /ws path
  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      ws.ping();
    }
  }, 25_000);
  heartbeat.unref();

  return {
    wss,
    getStats() {
      const byMatch = {};
      for (const [matchId, set] of rooms.entries()) {
        byMatch[matchId] = set.size;
      }
      return {
        totalClients: wss.clients.size,
        byMatch,
      };
    },
    close() {
      clearInterval(heartbeat);
      for (const set of rooms.values()) {
        if (set._unsubscribe) set._unsubscribe();
      }
      rooms.clear();
      return new Promise((resolve) => wss.close(resolve));
    },
  };
}
