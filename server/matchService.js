import { config } from './config.js';
import {
  buildMatchFacts,
  canPredictOver,
  computeScorecard,
  isValidBucket,
  scorePrediction,
} from './cricket.js';
import { generateNextDelivery } from './simulator.js';

export const VALID_REACTIONS = ['six', 'four', 'wicket', 'applause'];

const REACTION_BOOST = {
  six: 12,
  four: 8,
  wicket: 14,
  applause: 5,
};

export function createMatchService({ store, pubsub, ai }) {
  let simulatorTimer = null;
  let loopResetTimeout = null;
  let ticking = false;

  // Rolling 45s crowd-energy state per match (Virtual Stadium)
  const crowdStates = new Map();

  function getCrowdEnergy(matchId, now = Date.now()) {
    let state = crowdStates.get(matchId);
    if (!state) {
      state = {
        events: [],
        totals: { six: 0, four: 0, wicket: 0, applause: 0 },
        eventBoost: 0,
      };
      crowdStates.set(matchId, state);
    }

    const cutoff = now - 45_000;
    while (state.events.length > 0 && state.events[0].ts <= cutoff) {
      state.events.shift();
    }

    // Decay transient match-event hype smoothly
    const decayedBoost = Math.max(0, state.eventBoost * 0.94);
    state.eventBoost = decayedBoost;

    let recentReactionScore = 0;
    const recentCounts = { six: 0, four: 0, wicket: 0, applause: 0 };
    for (const ev of state.events) {
      const ageFactor = Math.max(0.15, 1 - (now - ev.ts) / 45_000);
      recentReactionScore += (REACTION_BOOST[ev.type] || 5) * ageFactor;
      if (recentCounts[ev.type] !== undefined) recentCounts[ev.type] += 1;
    }

    const energy = Math.min(100, Math.round(18 + recentReactionScore + decayedBoost));
    const atmosphere =
      energy >= 80
        ? 'Roaring Stadium'
        : energy >= 58
          ? 'Electric'
          : energy >= 36
            ? 'Buzzing'
            : 'Calm';

    return {
      energy,
      atmosphere,
      recentCounts,
      totals: { ...state.totals },
    };
  }

  function boostCrowdFromBall(matchId, ball) {
    getCrowdEnergy(matchId);
    const state = crowdStates.get(matchId);
    if (ball.isWicket) state.eventBoost = Math.min(45, state.eventBoost + 28);
    else if (ball.runsOffBat === 6) state.eventBoost = Math.min(45, state.eventBoost + 24);
    else if (ball.runsOffBat === 4) state.eventBoost = Math.min(45, state.eventBoost + 14);
  }

  function getMatchSnapshot(matchId) {
    const match = store.getMatch(matchId);
    if (!match) return null;
    const cycleBalls = store.getCycleBalls(matchId, match.cycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const summaries = store.getCycleSummaries(matchId, match.cycle);
    const leaderboard = store.getLeaderboard(matchId);
    return {
      match,
      cycleBalls,
      scorecard,
      summaries,
      leaderboard,
    };
  }

  function scoreOverPredictions(matchId, cycle, scorecard, innings, over) {
    const inn = scorecard.innings[innings - 1];
    const overSummary = inn?.oversSummary.find((o) => o.over === over);
    if (!overSummary || !overSummary.completed) return [];

    const pending = store.getPendingOverPredictions(matchId, cycle, innings, over);
    if (pending.length === 0) return [];

    const results = [];
    for (const pred of pending) {
      const scored = scorePrediction(pred.bucket, overSummary.runs);
      store.scorePredictionRow(pred.id, {
        points: scored.points,
        outcome: scored.outcome,
        actualRuns: overSummary.runs,
        actualBucket: scored.actualBucket,
      });
      results.push({
        predictionId: pred.id,
        userId: pred.user_id,
        innings,
        over,
        bucket: pred.bucket,
        actualRuns: overSummary.runs,
        actualBucket: scored.actualBucket,
        points: scored.points,
        outcome: scored.outcome,
      });
    }

    const leaderboard = store.getLeaderboard(matchId);
    pubsub.publish(matchId, {
      type: 'leaderboard',
      matchId,
      innings,
      over,
      actualRuns: overSummary.runs,
      actualBucket: overSummary.bucket,
      scored: results,
      leaderboard,
    });
    return results;
  }

  function triggerInningsSummaryAsync(matchId, cycle, innData, scorecard) {
    const existing = store.getInningsSummary(matchId, cycle, innData.innings);
    if (existing) return;

    ai.generateInningsSummary(innData, scorecard)
      .then((res) => {
        const saved = store.saveInningsSummary({
          matchId,
          cycle,
          innings: innData.innings,
          summary: res.summary,
          highlights: res.highlights,
        });
        pubsub.publish(matchId, {
          type: 'innings_summary',
          matchId,
          ...saved,
        });
      })
      .catch((err) => {
        console.warn('[matchService] Innings summary error:', err.message);
      });
  }

  function triggerBallCommentaryAsync(matchId, ball) {
    ai.generateBallCommentary(ball)
      .then((commentary) => {
        if (!commentary) return;
        store.setBallCommentary(matchId, ball.seq, commentary);
        pubsub.publish(matchId, {
          type: 'commentary',
          matchId,
          seq: ball.seq,
          innings: ball.innings,
          over: ball.over,
          overDisplay: ball.overDisplay,
          commentary,
        });
      })
      .catch((err) => {
        console.warn('[matchService] Commentary generation error:', err.message);
      });
  }

  /**
   * Appends a single delivery (simulated or admin-triggered) and fans it out immediately.
   * AI commentary and innings summary run asynchronously so they NEVER block the live feed.
   */
  function bowlNextBall(matchId, override = {}) {
    const match = store.getMatch(matchId);
    if (!match) {
      const err = new Error(`Match '${matchId}' not found`);
      err.status = 404;
      throw err;
    }

    if (override.reset) {
      const updatedMatch = store.advanceMatchCycle(matchId);
      const resetSnapshot = getMatchSnapshot(matchId);
      pubsub.publish(matchId, {
        type: 'cycle_reset',
        matchId,
        cycle: updatedMatch.cycle,
        scorecard: resetSnapshot.scorecard,
      });
      return { reset: true, cycle: updatedMatch.cycle, scorecard: resetSnapshot.scorecard };
    }

    const cycleBallsBefore = store.getCycleBalls(matchId, match.cycle);
    const scorecardBefore = computeScorecard(match, cycleBallsBefore);

    if (scorecardBefore.status === 'completed') {
      return { completed: true, scorecard: scorecardBefore };
    }

    const draft = generateNextDelivery(match, scorecardBefore, cycleBallsBefore, override);
    if (!draft) {
      return { completed: true, scorecard: scorecardBefore };
    }

    const savedBall = store.appendBall(matchId, draft);
    const updatedCycleBalls = [...cycleBallsBefore, savedBall];
    const updatedMatch = store.getMatch(matchId);
    const scorecardAfter = computeScorecard(updatedMatch, updatedCycleBalls);
    boostCrowdFromBall(matchId, savedBall);
    const crowdEnergy = getCrowdEnergy(matchId);

    // 1. Broadcast ball IMMEDIATELY (required contract: type="ball", increasing integer seq)
    pubsub.publish(matchId, {
      type: 'ball',
      ...savedBall,
      scorecard: scorecardAfter,
      crowdEnergy,
    });

    // 2. Score predictions if an over just completed
    if (savedBall.legal && updatedCycleBalls.filter((b) => b.innings === savedBall.innings && b.over === savedBall.over && b.legal).length === 6) {
      scoreOverPredictions(matchId, updatedMatch.cycle, scorecardAfter, savedBall.innings, savedBall.over);
    }

    // 3. Trigger G2 Innings Summary (3 highlights) asynchronously when innings 1 or 2 finishes
    if (!scorecardBefore.inn1Complete && scorecardAfter.inn1Complete) {
      triggerInningsSummaryAsync(matchId, updatedMatch.cycle, scorecardAfter.innings[0], scorecardAfter);
    }
    if (scorecardBefore.status !== 'completed' && scorecardAfter.status === 'completed') {
      triggerInningsSummaryAsync(matchId, updatedMatch.cycle, scorecardAfter.innings[1], scorecardAfter);
    }

    // 4. Generate AI commentary asynchronously (M6a: never blocks live feed)
    triggerBallCommentaryAsync(matchId, savedBall);

    return { ball: savedBall, scorecard: scorecardAfter };
  }

  function simulateDemoStep() {
    if (ticking) return;
    ticking = true;
    try {
      const snapshot = getMatchSnapshot('demo');
      if (!snapshot) return;
      if (snapshot.scorecard.status === 'completed') {
        if (!loopResetTimeout) {
          loopResetTimeout = setTimeout(() => {
            loopResetTimeout = null;
            try {
              bowlNextBall('demo', { reset: true });
              bowlNextBall('demo');
            } catch (err) {
              console.warn('[simulator] Loop reset error:', err.message);
            }
          }, config.demoLoopPauseMs);
          loopResetTimeout.unref();
        }
        return;
      }

      bowlNextBall('demo');
    } catch (err) {
      console.warn('[simulator] Tick error:', err.message);
    } finally {
      ticking = false;
    }
  }

  return {
    getMatch(matchId) {
      return store.getMatch(matchId);
    },

    listMatchesWithScorecards() {
      return store.listMatches().map((m) => {
        const balls = store.getCycleBalls(m.id, m.cycle);
        const scorecard = computeScorecard(m, balls);
        return {
          ...m,
          scorecard,
        };
      });
    },

    getMatchSnapshot,

    getCrowdEnergy(matchId) {
      return getCrowdEnergy(matchId);
    },

    addReaction(matchId, type, userName = 'Fan') {
      const match = store.getMatch(matchId);
      if (!match) return { error: 'Match not found', status: 404 };
      const cleanType = String(type || '').toLowerCase();
      if (!VALID_REACTIONS.includes(cleanType)) {
        return {
          error: `Reaction must be one of: ${VALID_REACTIONS.join(', ')}.`,
          status: 400,
        };
      }

      const now = Date.now();
      getCrowdEnergy(matchId, now);
      const state = crowdStates.get(matchId);
      state.events.push({ type: cleanType, ts: now });
      state.totals[cleanType] += 1;

      const crowdEnergy = getCrowdEnergy(matchId, now);
      const event = {
        type: 'crowd_energy',
        matchId,
        reaction: {
          id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
          type: cleanType,
          userName,
          ts: now,
        },
        crowdEnergy,
      };
      pubsub.publish(matchId, event);
      return { status: 201, ...event };
    },

    getBallsSince(matchId, sinceSeq) {
      return store.getBallsSince(matchId, sinceSeq);
    },

    placePrediction({ matchId, userId, innings, over, bucket }) {
      const match = store.getMatch(matchId);
      if (!match) return { error: 'Match not found', status: 404 };
      if (!isValidBucket(bucket)) {
        return { error: "Bucket must be one of '0-5', '6-10', or '11+'.", status: 400 };
      }

      const cycleBalls = store.getCycleBalls(matchId, match.cycle);
      const scorecard = computeScorecard(match, cycleBalls);
      const check = canPredictOver(scorecard, innings, over);
      if (!check.allowed) {
        return { error: check.reason, status: 409 };
      }

      const existing = store.getUserPrediction(
        matchId,
        match.cycle,
        userId,
        Number(innings),
        Number(over)
      );
      if (existing) {
        return {
          error: `You already placed a prediction (${existing.bucket}) for innings ${innings}, over ${over}.`,
          status: 409,
        };
      }

      try {
        const prediction = store.createPrediction({
          matchId,
          cycle: match.cycle,
          userId,
          innings: Number(innings),
          over: Number(over),
          bucket,
        });
        return { prediction, status: 201 };
      } catch (err) {
        if (String(err.message).includes('UNIQUE')) {
          return {
            error: `Duplicate prediction for innings ${innings}, over ${over}.`,
            status: 409,
          };
        }
        throw err;
      }
    },

    getUserPredictions(matchId, userId) {
      const match = store.getMatch(matchId);
      if (!match) return [];
      return store.getUserPredictionsForCycle(matchId, match.cycle, userId);
    },

    getLeaderboard(matchId) {
      return store.getLeaderboard(matchId);
    },

    getRecentChat(matchId, limit = 50) {
      return store.getRecentChat(matchId, limit);
    },

    async postChatMessage({ matchId, user, text }) {
      const match = store.getMatch(matchId);
      if (!match) return { error: 'Match not found', status: 404 };

      const moderation = await ai.moderateChat(text);
      if (!moderation.allowed) {
        return {
          error: moderation.reason || 'Message rejected by moderation.',
          category: moderation.category || 'moderation',
          status: 422,
        };
      }

      const msg = store.addChatMessage({
        matchId,
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        text: String(text).trim(),
      });

      pubsub.publish(matchId, {
        type: 'chat',
        ...msg,
      });

      return { message: msg, status: 201 };
    },

    async askMatch(matchId, question) {
      const snapshot = getMatchSnapshot(matchId);
      if (!snapshot) return { error: 'Match not found', status: 404 };
      const facts = buildMatchFacts(snapshot.scorecard, snapshot.cycleBalls);
      const response = await ai.askMatch(question, facts);
      return { ...response, status: 200 };
    },

    simulate(matchId, options = {}) {
      const match = store.getMatch(matchId);
      if (!match) return { error: 'Match not found', status: 404 };

      if (options.reset) {
        const res = bowlNextBall(matchId, { reset: true });
        return { status: 200, ...res };
      }

      const count = options.completeOver
        ? 6
        : Math.max(1, Math.min(30, Number.parseInt(options.count || '1', 10) || 1));

      const balls = [];
      let lastScorecard = null;
      for (let i = 0; i < count; i++) {
        const res = bowlNextBall(matchId, options);
        if (res.ball) balls.push(res.ball);
        lastScorecard = res.scorecard;
        if (res.completed) break;
      }

      return {
        status: 200,
        simulatedCount: balls.length,
        balls,
        scorecard: lastScorecard,
      };
    },

    startSimulator() {
      if (simulatorTimer) return;
      // Seed an opening ball right away if demo match has 0 balls in current cycle
      const snap = getMatchSnapshot('demo');
      if (snap && snap.cycleBalls.length === 0) {
        bowlNextBall('demo');
      }
      simulatorTimer = setInterval(simulateDemoStep, config.simulatorIntervalMs);
      simulatorTimer.unref();
      console.log(
        `[simulator] Always-live demo match running (1 ball every ${config.simulatorIntervalMs}ms, ${config.demoOversPerInnings} overs/innings)`
      );
    },

    stopSimulator() {
      if (simulatorTimer) {
        clearInterval(simulatorTimer);
        simulatorTimer = null;
      }
      if (loopResetTimeout) {
        clearTimeout(loopResetTimeout);
        loopResetTimeout = null;
      }
    },
  };
}
