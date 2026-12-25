export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'];

export function isValidBucket(bucket) {
  return typeof bucket === 'string' && PREDICTION_BUCKETS.includes(bucket);
}

export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = bucketForRuns(actualRuns);
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);

  if (predictedIdx === -1) return { points: 0, outcome: 'invalid', actualBucket };
  if (predictedIdx === actualIdx) return { points: 10, outcome: 'exact', actualBucket };
  if (Math.abs(predictedIdx - actualIdx) === 1) {
    return { points: 3, outcome: 'adjacent', actualBucket };
  }
  return { points: 0, outcome: 'miss', actualBucket };
}

export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / 6);
  const balls = safeBalls % 6;
  return `${completedOvers}.${balls}`;
}

export function calculateRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function calculateStrikeRate(runs, ballsFaced) {
  if (!ballsFaced || ballsFaced <= 0) return 0;
  return Number(((runs * 100) / ballsFaced).toFixed(1));
}

export function formatBallLabel(ball) {
  if (ball.isWicket) {
    return ball.totalRuns > 0 ? `W+${ball.totalRuns}` : 'W';
  }
  if (ball.extraType === 'wide') {
    return ball.extras > 1 ? `${ball.extras}wd` : 'wd';
  }
  if (ball.extraType === 'noball') {
    return ball.runsOffBat > 0 ? `${ball.totalRuns}nb` : 'nb';
  }
  if (ball.extraType === 'bye') {
    return `${ball.extras}b`;
  }
  if (ball.extraType === 'legbye') {
    return `${ball.extras}lb`;
  }
  return String(ball.runsOffBat ?? ball.totalRuns ?? 0);
}

function createEmptyInnings(number, battingTeam, bowlingTeam) {
  return {
    innings: number,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    completedOvers: 0,
    runRate: 0,
    extras: {
      total: 0,
      wide: 0,
      noball: 0,
      bye: 0,
      legbye: 0,
    },
    fours: 0,
    sixes: 0,
    dots: 0,
    batters: {},
    bowlers: {},
    oversSummary: {},
    fallOfWickets: [],
    lastBall: null,
  };
}

function ensureBatter(inn, name) {
  if (!inn.batters[name]) {
    inn.batters[name] = {
      name,
      team: inn.battingTeam,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      dots: 0,
      out: false,
      dismissal: 'not out',
      strikeRate: 0,
      order: Object.keys(inn.batters).length + 1,
    };
  }
  return inn.batters[name];
}

function ensureBowler(inn, name) {
  if (!inn.bowlers[name]) {
    inn.bowlers[name] = {
      name,
      team: inn.bowlingTeam,
      legalBalls: 0,
      overs: '0.0',
      runs: 0,
      wickets: 0,
      dots: 0,
      wides: 0,
      noballs: 0,
      economy: 0,
    };
  }
  return inn.bowlers[name];
}

/**
 * Computes complete, exact match scorecard from persisted ball records
 * belonging to the current cycle. Zero rounding drift, legal balls only for overs/RR.
 */
export function computeScorecard(matchMeta, balls) {
  const maxOvers = matchMeta.maxOvers || 5;
  const maxWickets = matchMeta.maxWickets || 10;
  const teamA = matchMeta.teamA;
  const teamB = matchMeta.teamB;

  const inn1 = createEmptyInnings(1, teamA, teamB);
  const inn2 = createEmptyInnings(2, teamB, teamA);
  const inningsMap = { 1: inn1, 2: inn2 };

  for (const ball of balls) {
    const inn = inningsMap[ball.innings];
    if (!inn) continue;

    const runsOffBat = Number(ball.runsOffBat) || 0;
    const extras = Number(ball.extras) || 0;
    const totalRuns = Number(ball.totalRuns ?? runsOffBat + extras);
    const legal = Boolean(ball.legal);

    inn.runs += totalRuns;
    if (legal) inn.legalBalls += 1;

    if (extras > 0) {
      inn.extras.total += extras;
      if (ball.extraType && inn.extras[ball.extraType] !== undefined) {
        inn.extras[ball.extraType] += extras;
      }
    }

    if (runsOffBat === 4 && !ball.extraType) inn.fours += 1;
    else if (runsOffBat === 4) inn.fours += 1;
    if (runsOffBat === 6) inn.sixes += 1;
    if (legal && totalRuns === 0 && !ball.isWicket) inn.dots += 1;

    // Batter stats
    const batter = ensureBatter(inn, ball.batter);
    if (ball.nonStriker) ensureBatter(inn, ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += runsOffBat;
    if (runsOffBat === 4) batter.fours += 1;
    if (runsOffBat === 6) batter.sixes += 1;
    if (legal && totalRuns === 0) batter.dots += 1;
    batter.strikeRate = calculateStrikeRate(batter.runs, batter.balls);

    // Bowler stats (byes/legbyes don't count against bowler runs)
    const bowler = ensureBowler(inn, ball.bowler);
    if (legal) bowler.legalBalls += 1;
    if (ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      bowler.runs += totalRuns;
    }
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'noball') bowler.noballs += 1;
    if (legal && totalRuns === 0) bowler.dots += 1;
    bowler.overs = formatOvers(bowler.legalBalls);
    bowler.economy = calculateRunRate(bowler.runs, bowler.legalBalls);

    // Wicket handling
    if (ball.isWicket) {
      inn.wickets += 1;
      if (ball.wicketType !== 'runout') {
        bowler.wickets += 1;
      }
      const dismissedName = ball.dismissedPlayer || ball.batter;
      const dismissedBatter = ensureBatter(inn, dismissedName);
      dismissedBatter.out = true;
      dismissedBatter.dismissal = ball.wicketType
        ? `${ball.wicketType} b ${ball.bowler}`.replace(
            'runout b ' + ball.bowler,
            'run out'
          )
        : `out b ${ball.bowler}`;
      inn.fallOfWickets.push({
        wicket: inn.wickets,
        runs: inn.runs,
        over: ball.overDisplay || formatOvers(inn.legalBalls),
        player: dismissedName,
        bowler: ball.bowler,
        type: ball.wicketType || 'out',
      });
    }

    // Per-over tracking (1-indexed over)
    const overNum = Number(ball.over);
    if (!inn.oversSummary[overNum]) {
      inn.oversSummary[overNum] = {
        over: overNum,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        deliveries: 0,
        completed: false,
        bucket: null,
        balls: [],
      };
    }
    const os = inn.oversSummary[overNum];
    os.runs += totalRuns;
    os.deliveries += 1;
    if (legal) os.legalBalls += 1;
    if (ball.isWicket) os.wickets += 1;
    os.balls.push({
      seq: ball.seq,
      label: ball.label || formatBallLabel(ball),
      isWicket: Boolean(ball.isWicket),
      runsOffBat,
      totalRuns,
      extraType: ball.extraType || null,
    });
    if (os.legalBalls >= 6) {
      os.completed = true;
      os.bucket = bucketForRuns(os.runs);
    }

    inn.overs = formatOvers(inn.legalBalls);
    inn.completedOvers = Math.floor(inn.legalBalls / 6);
    inn.runRate = calculateRunRate(inn.runs, inn.legalBalls);
    inn.lastBall = ball;
  }

  // Finalize innings completion & match status
  const inn1Complete =
    inn1.legalBalls >= maxOvers * 6 || inn1.wickets >= maxWickets;
  const target = inn1Complete ? inn1.runs + 1 : null;
  const inn2Started = inn2.legalBalls > 0 || inn2.runs > 0 || inn2.wickets > 0 || balls.some((b) => b.innings === 2);
  const inn2Chased = target !== null && inn2.runs >= target;
  const inn2Complete =
    inn2Chased ||
    inn2.legalBalls >= maxOvers * 6 ||
    inn2.wickets >= maxWickets;

  let status = 'live';
  let currentInnings = 1;
  let result = null;

  if (!inn1Complete) {
    currentInnings = 1;
    status = 'live';
  } else if (!inn2Complete) {
    currentInnings = 2;
    status = 'live';
  } else {
    currentInnings = 2;
    status = 'completed';
    if (inn2.runs >= inn1.runs + 1) {
      const wicketsLeft = Math.max(1, maxWickets - inn2.wickets);
      result = `${inn2.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn1.runs > inn2.runs) {
      const margin = inn1.runs - inn2.runs;
      result = `${inn1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
    } else {
      result = 'Match tied';
    }
  }

  const activeInn = inningsMap[currentInnings];
  const startedOversSet = new Set(
    balls.filter((b) => b.innings === currentInnings).map((b) => Number(b.over))
  );
  const startedOvers = startedOversSet.size > 0 ? Math.max(...startedOversSet) : 0;

  // Next predictable over (1-indexed). An over is open if it has not received any delivery yet.
  let nextPredictableOver = null;
  if (status === 'live') {
    const candidate = Math.max(activeInn.completedOvers + 1, startedOvers === activeInn.completedOvers + 1 ? activeInn.completedOvers + 2 : activeInn.completedOvers + 1);
    if (candidate <= maxOvers) {
      nextPredictableOver = candidate;
    }
  }

  const runsNeeded =
    currentInnings === 2 && target !== null ? Math.max(0, target - inn2.runs) : null;
  const ballsRemaining =
    currentInnings === 2 ? Math.max(0, maxOvers * 6 - inn2.legalBalls) : Math.max(0, maxOvers * 6 - inn1.legalBalls);
  const requiredRunRate =
    currentInnings === 2 && target !== null && status === 'live'
      ? ballsRemaining > 0
        ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
        : null
      : null;

  const formatInnings = (inn) => ({
    innings: inn.innings,
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: inn.overs,
    completedOvers: inn.completedOvers,
    runRate: inn.runRate,
    extras: inn.extras,
    fours: inn.fours,
    sixes: inn.sixes,
    dots: inn.dots,
    batters: Object.values(inn.batters).sort((a, b) => a.order - b.order),
    bowlers: Object.values(inn.bowlers),
    oversSummary: Object.values(inn.oversSummary).sort((a, b) => a.over - b.over),
    fallOfWickets: inn.fallOfWickets,
  });

  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const currentStriker = lastBall ? (lastBall.nextStriker || lastBall.batter) : null;
  const currentNonStriker = lastBall ? (lastBall.nextNonStriker || lastBall.nonStriker) : null;
  const currentBowler = lastBall ? lastBall.bowler : null;

  // Build recent balls (last 12 deliveries of current innings)
  const recentBalls = balls
    .filter((b) => b.innings === currentInnings)
    .slice(-12)
    .map((b) => ({
      seq: b.seq,
      over: b.over,
      overDisplay: b.overDisplay,
      label: b.label || formatBallLabel(b),
      isWicket: Boolean(b.isWicket),
      runsOffBat: Number(b.runsOffBat) || 0,
      totalRuns: Number(b.totalRuns) || 0,
      extraType: b.extraType || null,
    }));

  const currentOverNum = Math.min(
    maxOvers,
    Math.max(1, startedOvers > 0 ? startedOvers : activeInn.completedOvers + 1)
  );

  // Compute live Win Probability & Momentum Timeline (Feature #2)
  const winProbability = computeWinProbability({
    maxOvers,
    maxWickets,
    status,
    currentInnings,
    inn1,
    inn2,
    target,
  });

  const momentumTimeline = buildMomentumTimeline(balls, {
    maxOvers,
    maxWickets,
    teamA,
    teamB,
  });

  return {
    matchId: matchMeta.id,
    title: matchMeta.title,
    shortTitle: matchMeta.shortTitle || `${teamA.shortName} vs ${teamB.shortName}`,
    venue: matchMeta.venue,
    format: matchMeta.format || `T${maxOvers} Live`,
    cycle: matchMeta.cycle || 1,
    maxOvers,
    maxWickets,
    status,
    result,
    currentInnings,
    inn1Complete,
    inn2Started,
    startedOvers,
    currentOver: currentOverNum,
    nextPredictableOver,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    lastSeq: matchMeta.lastSeq ?? (lastBall ? lastBall.seq : 0),
    activeScore: {
      battingTeam: activeInn.battingTeam,
      bowlingTeam: activeInn.bowlingTeam,
      runs: activeInn.runs,
      wickets: activeInn.wickets,
      legalBalls: activeInn.legalBalls,
      overs: activeInn.overs,
      runRate: activeInn.runRate,
    },
    crease: {
      striker: currentStriker,
      nonStriker: currentNonStriker,
      bowler: currentBowler,
      strikerStats: currentStriker ? activeInn.batters[currentStriker] || null : null,
      nonStrikerStats: currentNonStriker ? activeInn.batters[currentNonStriker] || null : null,
      bowlerStats: currentBowler ? activeInn.bowlers[currentBowler] || null : null,
    },
    recentBalls,
    winProbability,
    momentumTimeline,
    innings: [formatInnings(inn1), formatInnings(inn2)],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Computes grounded Win Probability (%) for Team A and Team B from exact match state.
 * Uses par T20 run rate (9.0 RPO) & wickets in hand in 1st innings, and required run rate
 * vs resources remaining in 2nd innings.
 */
export function computeWinProbability({
  maxOvers,
  maxWickets,
  status,
  currentInnings,
  inn1,
  inn2,
  target,
}) {
  if (status === 'completed') {
    if (inn2.runs >= (target ?? inn1.runs + 1)) {
      return { teamA: 0, teamB: 100, favored: inn2.battingTeam.shortName, momentumLabel: 'Chase completed' };
    }
    if (inn1.runs > inn2.runs) {
      return { teamA: 100, teamB: 0, favored: inn1.battingTeam.shortName, momentumLabel: 'Defended total' };
    }
    return { teamA: 50, teamB: 50, favored: 'TIE', momentumLabel: 'Tied match' };
  }

  const totalBalls = maxOvers * 6;
  const parRpo = 9.0;

  let probTeamA = 50;
  let momentumLabel = 'Even contest';

  if (currentInnings === 1) {
    if (inn1.legalBalls === 0 && inn1.runs === 0) {
      probTeamA = 50;
    } else {
      const progress = inn1.legalBalls / Math.max(1, totalBalls);
      const currentRpo = inn1.legalBalls > 0 ? (inn1.runs * 6) / inn1.legalBalls : parRpo;
      const runDiffFactor = (currentRpo - parRpo) * 2.4 * Math.max(0.35, progress);
      const expectedWickets = progress * 3.2;
      const wicketDiffFactor = (expectedWickets - inn1.wickets) * 4.5;
      const raw = 50 + runDiffFactor + wicketDiffFactor;
      probTeamA = Math.round(Math.max(8, Math.min(92, raw)));
      momentumLabel =
        probTeamA >= 60
          ? `${inn1.battingTeam.shortName} accelerating`
          : probTeamA <= 40
            ? `${inn1.bowlingTeam.shortName} on top`
            : 'Balanced 1st innings';
    }
  } else {
    const chaseTarget = target ?? inn1.runs + 1;
    const runsNeeded = Math.max(0, chaseTarget - inn2.runs);
    const ballsRemaining = Math.max(0, totalBalls - inn2.legalBalls);
    const wicketsInHand = Math.max(0, maxWickets - inn2.wickets);

    if (runsNeeded <= 0) {
      probTeamA = 0;
    } else if (ballsRemaining === 0 || wicketsInHand === 0) {
      probTeamA = 100;
    } else {
      const rrr = (runsNeeded * 6) / ballsRemaining;
      const crr = inn2.legalBalls > 0 ? (inn2.runs * 6) / inn2.legalBalls : parRpo;
      // Team B advantage rises when RRR is comfortable and wickets remain
      const rrrPressure = (parRpo - rrr) * 4.8;
      const formBoost = (crr - rrr) * 1.4;
      const wicketBuffer = (wicketsInHand - 5) * 3.2;
      const probTeamB = Math.round(Math.max(4, Math.min(96, 52 + rrrPressure + formBoost + wicketBuffer)));
      probTeamA = 100 - probTeamB;
      momentumLabel =
        probTeamB >= 65
          ? `${inn2.battingTeam.shortName} cruising`
          : probTeamA >= 65
            ? `${inn1.battingTeam.shortName} squeezing`
            : 'Tight chase';
    }
  }

  const probTeamB = 100 - probTeamA;
  return {
    teamA: probTeamA,
    teamB: probTeamB,
    favored: probTeamA === probTeamB ? 'EVEN' : probTeamA > probTeamB ? inn1.battingTeam.shortName : inn2.battingTeam.shortName,
    momentumLabel,
  };
}

function buildMomentumTimeline(balls, { maxOvers, maxWickets, teamA, teamB }) {
  if (!balls || balls.length === 0) return [];
  const totalBalls = maxOvers * 6;
  const parRpo = 9.0;

  let inn1Runs = 0;
  let inn1Wickets = 0;
  let inn1Legal = 0;
  let inn2Runs = 0;
  let inn2Wickets = 0;
  let inn2Legal = 0;

  const points = [];
  for (const b of balls) {
    const r = Number(b.totalRuns) || 0;
    const legal = Boolean(b.legal);
    const w = b.isWicket ? 1 : 0;

    if (b.innings === 1) {
      inn1Runs += r;
      inn1Wickets += w;
      if (legal) inn1Legal += 1;
    } else {
      inn2Runs += r;
      inn2Wickets += w;
      if (legal) inn2Legal += 1;
    }

    let teamAProb = 50;
    if (b.innings === 1) {
      const progress = inn1Legal / Math.max(1, totalBalls);
      const crr = inn1Legal > 0 ? (inn1Runs * 6) / inn1Legal : parRpo;
      const raw = 50 + (crr - parRpo) * 2.4 * Math.max(0.35, progress) + (progress * 3.2 - inn1Wickets) * 4.5;
      teamAProb = Math.round(Math.max(8, Math.min(92, raw)));
    } else {
      const target = inn1Runs + 1;
      const runsNeeded = Math.max(0, target - inn2Runs);
      const ballsRem = Math.max(0, totalBalls - inn2Legal);
      const wktHand = Math.max(0, maxWickets - inn2Wickets);
      if (runsNeeded <= 0) teamAProb = 0;
      else if (ballsRem === 0 || wktHand === 0) teamAProb = 100;
      else {
        const rrr = (runsNeeded * 6) / ballsRem;
        const crr = inn2Legal > 0 ? (inn2Runs * 6) / inn2Legal : parRpo;
        const probB = Math.round(Math.max(4, Math.min(96, 52 + (parRpo - rrr) * 4.8 + (crr - rrr) * 1.4 + (wktHand - 5) * 3.2)));
        teamAProb = 100 - probB;
      }
    }

    points.push({
      seq: b.seq,
      innings: b.innings,
      overDisplay: b.overDisplay,
      teamAProb,
      teamBProb: 100 - teamAProb,
      label: b.label,
      isWicket: Boolean(b.isWicket),
      runs: r,
      teamAShort: teamA.shortName,
      teamBShort: teamB.shortName,
    });
  }

  return points.slice(-36);
}

/**
 * Check if a prediction for (innings, over) is open (not yet started) for the current scorecard.
 */
export function canPredictOver(scorecard, innings, over) {
  const innNum = Number(innings);
  const overNum = Number(over);

  if (!Number.isInteger(innNum) || (innNum !== 1 && innNum !== 2)) {
    return { allowed: false, reason: 'Innings must be 1 or 2.' };
  }
  if (!Number.isInteger(overNum) || overNum < 1 || overNum > scorecard.maxOvers) {
    return {
      allowed: false,
      reason: `Over must be between 1 and ${scorecard.maxOvers}.`,
    };
  }
  if (scorecard.status === 'completed') {
    return { allowed: false, reason: 'Match is completed. Wait for the next match cycle.' };
  }
  if (innNum < scorecard.currentInnings) {
    return { allowed: false, reason: `Innings ${innNum} has already finished.` };
  }
  if (innNum === scorecard.currentInnings && overNum <= scorecard.startedOvers) {
    return {
      allowed: false,
      reason: `Over ${overNum} of innings ${innNum} has already started and predictions are locked.`,
    };
  }
  return { allowed: true };
}

/**
 * Builds verified match facts & leaderboard aggregates used by the grounded AI Q&A engine.
 */
export function buildMatchFacts(scorecard, balls) {
  const allBatters = [];
  const allBowlers = [];
  for (const inn of scorecard.innings) {
    for (const b of inn.batters) {
      allBatters.push({ ...b, innings: inn.innings, team: inn.battingTeam });
    }
    for (const bw of inn.bowlers) {
      allBowlers.push({ ...bw, innings: inn.innings, team: inn.bowlingTeam });
    }
  }

  const topScorer = [...allBatters].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls
  )[0] || null;

  const topWicketTaker = [...allBowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs
  )[0] || null;

  const mostSixes = [...allBatters].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0] || null;
  const mostFours = [...allBatters].sort((a, b) => b.fours - a.fours || b.runs - a.runs)[0] || null;

  const bestEconomy = [...allBowlers]
    .filter((b) => b.legalBalls >= 6)
    .sort((a, b) => a.economy - b.economy || b.wickets - a.wickets)[0] || null;

  const bestStrikeRate = [...allBatters]
    .filter((b) => b.balls >= 3)
    .sort((a, b) => b.strikeRate - a.strikeRate || b.runs - a.runs)[0] || null;

  const totalRuns = scorecard.innings.reduce((acc, i) => acc + i.runs, 0);
  const totalWickets = scorecard.innings.reduce((acc, i) => acc + i.wickets, 0);
  const totalFours = scorecard.innings.reduce((acc, i) => acc + i.fours, 0);
  const totalSixes = scorecard.innings.reduce((acc, i) => acc + i.sixes, 0);
  const totalExtras = scorecard.innings.reduce((acc, i) => acc + i.extras.total, 0);

  return {
    matchTitle: scorecard.title,
    venue: scorecard.venue,
    cycle: scorecard.cycle,
    status: scorecard.status,
    result: scorecard.result,
    currentInnings: scorecard.currentInnings,
    target: scorecard.target,
    runsNeeded: scorecard.runsNeeded,
    ballsRemaining: scorecard.ballsRemaining,
    requiredRunRate: scorecard.requiredRunRate,
    activeScore: scorecard.activeScore,
    maxOvers: scorecard.maxOvers,
    totalBallsRecorded: balls.length,
    totals: {
      runs: totalRuns,
      wickets: totalWickets,
      fours: totalFours,
      sixes: totalSixes,
      extras: totalExtras,
    },
    topScorer,
    topWicketTaker,
    mostSixes,
    mostFours,
    bestEconomy,
    bestStrikeRate,
    innings: scorecard.innings,
    recentBalls: balls.slice(-6).map((b) => ({
      seq: b.seq,
      innings: b.innings,
      overDisplay: b.overDisplay,
      batter: b.batter,
      bowler: b.bowler,
      label: b.label,
      totalRuns: b.totalRuns,
      runsOffBat: b.runsOffBat,
      isWicket: b.isWicket,
      wicketType: b.wicketType,
      extraType: b.extraType,
    })),
  };
}
