import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server/index.js';
import { config } from '../server/config.js';

async function jsonReq(baseUrl, path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

test('HTTP contract, RBAC, predictions, rate-limit, moderation, and Ask the match', async () => {
  const runtime = await startServer({
    port: 0,
    dbPath: ':memory:',
    simulatorEnabled: false,
    redisUrl: '',
  });
  const baseUrl = `http://127.0.0.1:${runtime.port}`;

  try {
    // 1. Health
    const health = await jsonReq(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    // 2. Signup (attempting role escalation must still assign 'fan')
    const signup = await jsonReq(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'fan1@example.com',
        password: 'password123',
        name: 'Aarav',
        role: 'admin',
      },
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.token);
    assert.equal(signup.data.user.role, 'fan');
    const fanToken = signup.data.token;

    // 3. Login as seeded admin
    const adminLogin = await jsonReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: config.adminEmail, password: config.adminPassword },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    const adminToken = adminLogin.data.token;

    // 4. Simulate endpoint enforces admin role (401 unauth, 403 fan, 200 admin)
    const unauthSim = await jsonReq(baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { count: 1 },
    });
    assert.equal(unauthSim.status, 401);

    const fanSim = await jsonReq(baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: fanToken,
      body: { count: 1 },
    });
    assert.equal(fanSim.status, 403);

    // 5. Fan places a prediction on Innings 1 Over 1 BEFORE it starts
    const pred1 = await jsonReq(baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '6-10' },
    });
    assert.equal(pred1.status, 201);

    // Double prediction for same over blocked (409)
    const dupPred = await jsonReq(baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '0-5' },
    });
    assert.equal(dupPred.status, 409);

    // 6. Admin simulates 1st ball of Over 1 (4 runs) -> Over 1 is now locked!
    const simBall1 = await jsonReq(baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { outcome: '4' },
    });
    assert.equal(simBall1.status, 200);
    assert.equal(simBall1.data.balls[0].seq, 1);

    // Predicting Over 1 after it started must fail
    const signup2 = await jsonReq(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan2@example.com', password: 'password123', name: 'Diya' },
    });
    const fan2Token = signup2.data.token;

    const lockedPred = await jsonReq(baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      token: fan2Token,
      body: { innings: 1, over: 1, bucket: '0-5' },
    });
    assert.equal(lockedPred.status, 409);

    // Admin finishes Over 1 with 5 more 1-run balls -> total Over 1 = 9 runs (bucket 6-10 -> exact 10 pts!)
    for (let i = 0; i < 5; i++) {
      await jsonReq(baseUrl, '/api/matches/demo/simulate', {
        method: 'POST',
        token: adminToken,
        body: { outcome: '1' },
      });
    }

    const lb = await jsonReq(baseUrl, '/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.equal(lb.data.leaderboard[0].name, 'Aarav');
    assert.equal(lb.data.leaderboard[0].points, 10);

    // 7. Replay balls endpoint ?since=2 returns seq 3..6
    const sinceRes = await jsonReq(baseUrl, '/api/matches/demo/balls?since=2');
    assert.equal(sinceRes.status, 200);
    assert.deepEqual(
      sinceRes.data.balls.map((b) => b.seq),
      [3, 4, 5, 6]
    );

    // 8. Matches list
    const matchesRes = await jsonReq(baseUrl, '/api/matches');
    assert.equal(matchesRes.status, 200);
    assert.equal(matchesRes.data.matches[0].id, 'demo');
    assert.equal(matchesRes.data.matches[0].scorecard.activeScore.overs, '1.0');

    // 9. Ask the match (grounded)
    const askTop = await jsonReq(baseUrl, '/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Who is the top scorer?' },
    });
    assert.equal(askTop.status, 200);
    assert.ok(askTop.data.answer.length > 0);
    assert.equal(askTop.data.grounded, true);

    const askWeather = await jsonReq(baseUrl, '/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'What is the weather forecast tomorrow?' },
    });
    assert.equal(askWeather.status, 200);
    assert.equal(askWeather.data.refused, true);

    // 10. Fan chat moderation (422) and rate limit (5 / 10s -> 6th returns 429)
    const abusive = await jsonReq(baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: 'fuck this umpire' },
    });
    assert.equal(abusive.status, 422);

    for (let i = 1; i <= 5; i++) {
      const okChat = await jsonReq(baseUrl, '/api/matches/demo/chat', {
        method: 'POST',
        token: fan2Token,
        body: { text: `Great shot #${i}!` },
      });
      assert.equal(okChat.status, 201);
    }

    const rateLimited = await jsonReq(baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token: fan2Token,
      body: { text: '6th message too fast' },
    });
    assert.equal(rateLimited.status, 429);

    // 11. Virtual Stadium Crowd Energy Reactions + Shot Meta + Win Probability
    assert.ok(simBall1.data.balls[0].shotMeta);
    assert.ok(simBall1.data.balls[0].shotMeta.shotType);
    assert.ok(simBall1.data.scorecard.winProbability);

    const reactRes = await jsonReq(baseUrl, '/api/matches/demo/reactions', {
      method: 'POST',
      token: fanToken,
      body: { type: 'six' },
    });
    assert.equal(reactRes.status, 201);
    assert.ok(reactRes.data.crowdEnergy.energy > 0);
    assert.equal(reactRes.data.crowdEnergy.totals.six, 1);

    const badReact = await jsonReq(baseUrl, '/api/matches/demo/reactions', {
      method: 'POST',
      body: { type: 'invalid' },
    });
    assert.equal(badReact.status, 400);
  } finally {
    await runtime.stop();
  }
});
