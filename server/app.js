import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import {
  createAuthMiddleware,
  hashPassword,
  sanitizeUser,
  signToken,
  verifyPassword,
} from './auth.js';
import { SlidingWindowRateLimiter } from './rateLimit.js';

export function createApp({ store, matchService, ai, pubsub, getWsStats }) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '256kb' }));

  const auth = createAuthMiddleware((id) => store.getUserById(id));
  const chatRateLimiter = new SlidingWindowRateLimiter({
    maxRequests: config.chatRateLimit.maxMessages,
    windowMs: config.chatRateLimit.windowMs,
  });

  // --------------------------------------------------------------------------
  // Health & Meta
  // --------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      instanceId: config.instanceId,
      pubsubMode: pubsub.mode,
      aiProvider: ai.provider,
      ws: getWsStats ? getWsStats() : { totalClients: 0 },
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  // --------------------------------------------------------------------------
  // Auth (M1: signup always creates 'fan'; role enforced on server)
  // --------------------------------------------------------------------------
  app.post('/api/auth/signup', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();

    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (name.length < 2 || name.length > 50) {
      return res.status(400).json({ error: 'Name must be between 2 and 50 characters.' });
    }

    const existing = store.getUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // Server always assigns role='fan' on public signup (ignores any req.body.role)
    const userRow = store.createUser({
      email,
      name,
      passwordHash: hashPassword(password),
      role: 'fan',
    });
    const user = sanitizeUser(userRow);
    const token = signToken(user);

    return res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const userRow = store.getUserByEmail(email);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = sanitizeUser(userRow);
    const token = signToken(user);
    return res.json({ token, user });
  });

  app.get('/api/auth/me', auth.requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // --------------------------------------------------------------------------
  // Matches & Sequenced Balls (M2 & M3)
  // --------------------------------------------------------------------------
  app.get('/api/matches', (_req, res) => {
    const matches = matchService.listMatchesWithScorecards();
    res.json({ matches });
  });

  app.get('/api/matches/:id', (req, res) => {
    const snapshot = matchService.getMatchSnapshot(req.params.id);
    if (!snapshot) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    res.json({
      match: snapshot.match,
      scorecard: snapshot.scorecard,
      summaries: snapshot.summaries,
      leaderboard: snapshot.leaderboard,
    });
  });

  app.get('/api/matches/:id/balls', (req, res) => {
    const match = matchService.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const sinceRaw = req.query.since;
    const since = sinceRaw !== undefined ? Math.max(0, Number.parseInt(String(sinceRaw), 10) || 0) : 0;
    const balls = matchService.getBallsSince(req.params.id, since);
    res.json({ balls, lastSeq: match.lastSeq });
  });

  // --------------------------------------------------------------------------
  // Predictions & Leaderboard (M4)
  // --------------------------------------------------------------------------
  app.get('/api/matches/:id/predictions', auth.requireAuth, (req, res) => {
    const match = matchService.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    const predictions = matchService.getUserPredictions(req.params.id, req.user.id);
    res.json({ predictions });
  });

  app.post('/api/matches/:id/predictions', auth.requireAuth, (req, res) => {
    const { innings, over, bucket } = req.body || {};
    const result = matchService.placePrediction({
      matchId: req.params.id,
      userId: req.user.id,
      innings,
      over,
      bucket,
    });
    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.status(201).json({ prediction: result.prediction });
  });

  app.get('/api/matches/:id/leaderboard', (req, res) => {
    const match = matchService.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    const leaderboard = matchService.getLeaderboard(req.params.id);
    res.json({ leaderboard });
  });

  // --------------------------------------------------------------------------
  // Fan Chat (M5: realtime + 5 msgs / 10s rate limit + AI moderation 422)
  // --------------------------------------------------------------------------
  app.get('/api/matches/:id/chat', (req, res) => {
    const match = matchService.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    const messages = matchService.getRecentChat(req.params.id, 60);
    res.json({ messages });
  });

  app.post('/api/matches/:id/chat', auth.requireAuth, async (req, res, next) => {
    try {
      const text = req.body?.text;
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Message text is required.' });
      }

      const rateKey = `${req.params.id}:${req.user.id}`;
      const limitCheck = chatRateLimiter.check(rateKey);
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
        return res.status(429).json({
          error: `Rate limit exceeded: max ${config.chatRateLimit.maxMessages} messages per ${config.chatRateLimit.windowMs / 1000} seconds. Try again in ${limitCheck.retryAfterSec}s.`,
          retryAfterSec: limitCheck.retryAfterSec,
        });
      }

      const result = await matchService.postChatMessage({
        matchId: req.params.id,
        user: req.user,
        text,
      });

      if (result.error) {
        return res.status(result.status).json({
          error: result.error,
          category: result.category,
        });
      }

      return res.status(201).json({ message: result.message });
    } catch (err) {
      return next(err);
    }
  });

  // --------------------------------------------------------------------------
  // Virtual Stadium Reactions & Crowd Energy Meter (Feature #1)
  // --------------------------------------------------------------------------
  app.get('/api/matches/:id/reactions', (req, res) => {
    const match = matchService.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    res.json({ crowdEnergy: matchService.getCrowdEnergy(req.params.id) });
  });

  app.post('/api/matches/:id/reactions', auth.optionalAuth, (req, res) => {
    const reactionType = req.body?.type;
    const result = matchService.addReaction(
      req.params.id,
      reactionType,
      req.user?.name || 'Crowd Fan'
    );
    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.status(201).json({
      reaction: result.reaction,
      crowdEnergy: result.crowdEnergy,
    });
  });

  // --------------------------------------------------------------------------
  // Ask the Match (M6b: Grounded AI Q&A)
  // --------------------------------------------------------------------------
  app.post('/api/matches/:id/ask', auth.optionalAuth, async (req, res, next) => {
    try {
      const question = String(req.body?.question || '').trim();
      if (!question) {
        return res.status(400).json({ error: 'Question is required.' });
      }
      const result = await matchService.askMatch(req.params.id, question);
      if (result.error) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({
        answer: result.answer,
        grounded: result.grounded,
        refused: Boolean(result.refused),
        citations: result.citations || [],
      });
    } catch (err) {
      return next(err);
    }
  });

  // --------------------------------------------------------------------------
  // Admin Simulation Control (M1: strictly admin role only)
  // --------------------------------------------------------------------------
  app.post(
    '/api/matches/:id/simulate',
    auth.requireAuth,
    auth.requireRole('admin'),
    (req, res) => {
      const result = matchService.simulate(req.params.id, req.body || {});
      if (result.error) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    }
  );

  // --------------------------------------------------------------------------
  // Serve Built Frontend (SPA) in local/standalone mode (Vercel serves dist/ via CDN)
  // --------------------------------------------------------------------------
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!process.env.VERCEL && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        return next();
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Error handler
  app.use((err, _req, res, _next) => {
    console.error('[api] Unhandled error:', err);
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error',
    });
  });

  return { app, chatRateLimiter };
}
