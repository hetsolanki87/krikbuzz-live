import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import { config } from '../server/config.js';

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const balls = [];
    const waiters = new Map();

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') {
        balls.push({ ...msg, receivedAt: performance.now() });
        const waiter = waiters.get(msg.seq);
        if (waiter) {
          waiters.delete(msg.seq);
          waiter(msg);
        }
      }
    });

    ws.once('open', () =>
      resolve({
        ws,
        balls,
        waitForSeq(seq, timeoutMs = 2000) {
          const existing = balls.find((b) => b.seq === seq);
          if (existing) return Promise.resolve(existing);
          return new Promise((res, rej) => {
            const t = setTimeout(() => {
              waiters.delete(seq);
              rej(new Error(`Timed out waiting for seq ${seq}`));
            }, timeoutMs);
            waiters.set(seq, (msg) => {
              clearTimeout(t);
              res(msg);
            });
          });
        },
        close() {
          return new Promise((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.once('close', res);
            ws.close();
          });
        },
      })
    );

    ws.once('error', reject);
  });
}

test('50 concurrent WebSocket clients receive every ball within 1s and reconnect replays missed balls in order', async () => {
  const runtime = await startServer({
    port: 0,
    dbPath: ':memory:',
    simulatorEnabled: false,
    redisUrl: '',
  });

  const baseUrl = `http://127.0.0.1:${runtime.port}`;
  const wsBase = `ws://127.0.0.1:${runtime.port}/ws`;
  const clients = [];

  try {
    // Login admin to trigger deterministic deliveries
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
    });
    const { token: adminToken } = await loginRes.json();

    // Connect 50 concurrent WebSocket clients
    for (let i = 0; i < 50; i++) {
      clients.push(await connectWs(`${wsBase}?matchId=demo&since=0`));
    }

    // Bowl 4 live balls and measure fan-out latency across all 50 clients
    let maxLatencyMs = 0;
    for (let seq = 1; seq <= 4; seq++) {
      const sentAt = performance.now();
      const waiters = clients.map((c) => c.waitForSeq(seq, 1000));
      const simRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ outcome: seq % 2 === 0 ? '4' : '1' }),
      });
      assert.equal(simRes.status, 200);
      await Promise.all(waiters);

      for (const c of clients) {
        const received = c.balls.find((b) => b.seq === seq);
        assert.ok(received);
        assert.equal(received.type, 'ball');
        maxLatencyMs = Math.max(maxLatencyMs, received.receivedAt - sentAt);
      }
    }

    assert.ok(maxLatencyMs < 1000, `Expected fan-out < 1000ms, got ${maxLatencyMs.toFixed(1)}ms`);

    // Verify reconnect replay: disconnect client[0] at seq=4
    await clients[0].close();

    // Emit seq=5 and seq=6 while client[0] is disconnected
    for (const seq of [5, 6]) {
      const simRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ outcome: '6' }),
      });
      assert.equal(simRes.status, 200);
      await Promise.all(clients.slice(1).map((c) => c.waitForSeq(seq, 1000)));
    }

    // Reconnect client[0] with since=4 and also emit live seq=7
    const reconnected = await connectWs(`${wsBase}?matchId=demo&since=4`);
    clients[0] = reconnected;

    await Promise.all([reconnected.waitForSeq(5, 1000), reconnected.waitForSeq(6, 1000)]);

    await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ outcome: '0' }),
    });
    await reconnected.waitForSeq(7, 1000);

    // Must have received strictly [5, 6, 7] in order with zero duplicates
    assert.deepEqual(
      reconnected.balls.map((b) => b.seq),
      [5, 6, 7]
    );
  } finally {
    await Promise.all(clients.map((c) => c.close().catch(() => {})));
    await runtime.stop();
  }
});
