import { formatBallLabel, formatOvers } from './cricket.js';

export const TEAM_ROSTERS = {
  IND: {
    batters: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Kuldeep Yadav',
      'Axar Patel',
    ],
  },
  AUS: {
    batters: [
      'Travis Head',
      'Mitchell Marsh',
      'Josh Inglis',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Matthew Wade',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Pat Cummins',
      'Josh Hazlewood',
      'Adam Zampa',
      'Glenn Maxwell',
    ],
  },
};

function pickWeighted(options) {
  const total = options.reduce((s, o) => s + o.weight, 0);
  let r = Math.random() * total;
  for (const opt of options) {
    r -= opt.weight;
    if (r <= 0) return opt;
  }
  return options[0];
}

function getRosterForInnings(matchMeta, inningsNum) {
  const battingTeam = inningsNum === 1 ? matchMeta.teamA : matchMeta.teamB;
  const bowlingTeam = inningsNum === 1 ? matchMeta.teamB : matchMeta.teamA;
  const batRoster = TEAM_ROSTERS[battingTeam.shortName]?.batters || TEAM_ROSTERS.IND.batters;
  const bowlRoster = TEAM_ROSTERS[bowlingTeam.shortName]?.bowlers || TEAM_ROSTERS.AUS.bowlers;
  return { batRoster, bowlRoster };
}

/**
 * Computes the next realistic cricket delivery from the current cycle's balls
 * (plus optional admin override such as outcome: '6' | '4' | 'W' | '0' | '1' | '2' | 'wide' | 'noball').
 */
export function generateNextDelivery(matchMeta, scorecard, cycleBalls, override = {}) {
  if (scorecard.status === 'completed') {
    return null;
  }

  const innings = scorecard.currentInnings;
  const innData = scorecard.innings[innings - 1];
  const { batRoster, bowlRoster } = getRosterForInnings(matchMeta, innings);

  const innBalls = cycleBalls.filter((b) => b.innings === innings);
  const legalBallsBefore = innData.legalBalls;
  const completedOvers = Math.floor(legalBallsBefore / 6);
  const ballIdxInOver = (legalBallsBefore % 6) + 1; // 1..6
  const currentOver = completedOvers + 1; // 1-indexed over

  // Determine striker, non-striker, and bowler from the last ball of this innings
  let striker = batRoster[0];
  let nonStriker = batRoster[1];
  if (innBalls.length > 0) {
    const prev = innBalls[innBalls.length - 1];
    striker = prev.nextStriker;
    nonStriker = prev.nextNonStriker;
  }

  // Pick bowler for this over (rotate bowler every over, never repeat consecutive over)
  const existingOverBall = innBalls.find((b) => b.over === currentOver);
  let bowler;
  if (existingOverBall) {
    bowler = existingOverBall.bowler;
  } else {
    const prevOverBall = innBalls.find((b) => b.over === currentOver - 1);
    const prevBowler = prevOverBall?.bowler;
    const candidateIdx = (currentOver - 1) % bowlRoster.length;
    bowler = bowlRoster[candidateIdx];
    if (bowler === prevBowler) {
      bowler = bowlRoster[(candidateIdx + 1) % bowlRoster.length];
    }
  }

  // Determine delivery outcome
  let legal = true;
  let runsOffBat = 0;
  let extras = 0;
  let extraType = null;
  let isWicket = false;
  let wicketType = null;

  const forced = override.outcome !== undefined ? String(override.outcome).toLowerCase() : null;
  if (forced === 'w' || forced === 'wicket') {
    isWicket = true;
    wicketType = override.wicketType || 'caught';
  } else if (forced === 'wide' || forced === 'wd') {
    legal = false;
    extras = 1;
    extraType = 'wide';
  } else if (forced === 'noball' || forced === 'nb') {
    legal = false;
    extras = 1;
    extraType = 'noball';
    runsOffBat = Number(override.runs ?? 1);
  } else if (forced === 'bye' || forced === 'b') {
    extras = Number(override.runs ?? 1);
    extraType = 'bye';
  } else if (forced === 'legbye' || forced === 'lb') {
    extras = Number(override.runs ?? 1);
    extraType = 'legbye';
  } else if (override.runs !== undefined || (forced !== null && ['0', '1', '2', '3', '4', '6'].includes(forced))) {
    runsOffBat = Number(override.runs ?? forced);
  } else {
    // Weighted T20 outcome distribution
    const chosen = pickWeighted([
      { kind: 'dot', weight: 28 },
      { kind: '1', weight: 32 },
      { kind: '2', weight: 10 },
      { kind: '3', weight: 2 },
      { kind: '4', weight: 13 },
      { kind: '6', weight: 7 },
      { kind: 'wicket', weight: 4.5 },
      { kind: 'wide', weight: 2 },
      { kind: 'noball', weight: 0.8 },
      { kind: 'legbye', weight: 0.7 },
    ]);

    if (chosen.kind === 'dot') runsOffBat = 0;
    else if (chosen.kind === '1') runsOffBat = 1;
    else if (chosen.kind === '2') runsOffBat = 2;
    else if (chosen.kind === '3') runsOffBat = 3;
    else if (chosen.kind === '4') runsOffBat = 4;
    else if (chosen.kind === '6') runsOffBat = 6;
    else if (chosen.kind === 'wicket') {
      isWicket = true;
      wicketType = pickWeighted([
        { t: 'caught', weight: 52 },
        { t: 'bowled', weight: 22 },
        { t: 'lbw', weight: 14 },
        { t: 'runout', weight: 8 },
        { t: 'stumped', weight: 4 },
      ]).t;
    } else if (chosen.kind === 'wide') {
      legal = false;
      extras = 1;
      extraType = 'wide';
    } else if (chosen.kind === 'noball') {
      legal = false;
      extras = 1;
      extraType = 'noball';
      runsOffBat = Math.random() < 0.3 ? 4 : 1;
    } else if (chosen.kind === 'legbye') {
      extras = 1;
      extraType = 'legbye';
    }
  }

  const totalRuns = runsOffBat + extras;
  const newLegalBalls = legal ? legalBallsBefore + 1 : legalBallsBefore;
  const overDisplay = legal
    ? formatOvers(newLegalBalls)
    : `${completedOvers}.${ballIdxInOver}${extraType === 'wide' ? 'wd' : 'nb'}`;

  // Strike rotation & next batter selection
  let nextStriker = striker;
  let nextNonStriker = nonStriker;
  let dismissedPlayer = null;

  if (isWicket) {
    dismissedPlayer = striker;
    const nextBatterIdx = innData.wickets + 2; // 0 & 1 opened, so 1st wicket brings index 2
    if (nextBatterIdx < batRoster.length) {
      nextStriker = batRoster[nextBatterIdx];
    }
  } else {
    // Runs that swap strike: odd runsOffBat, or odd byes/legbyes
    const strikeRuns = extraType === 'wide' ? extras - 1 : runsOffBat + (extraType === 'bye' || extraType === 'legbye' ? extras : 0);
    if (strikeRuns % 2 === 1) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }
  }

  // End of over swaps strike
  if (legal && newLegalBalls % 6 === 0) {
    [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
  }

  const ballDraft = {
    cycle: matchMeta.cycle,
    innings,
    over: currentOver,
    ballInOver: ballIdxInOver,
    overDisplay,
    legal,
    runsOffBat,
    extras,
    extraType,
    totalRuns,
    isWicket,
    wicketType,
    dismissedPlayer,
    batter: striker,
    nonStriker,
    nextStriker,
    nextNonStriker,
    bowler,
    shotMeta: buildShotMeta({ runsOffBat, isWicket, wicketType, extraType }),
  };
  ballDraft.label = formatBallLabel(ballDraft);
  return ballDraft;
}

const FIELD_REGIONS = [
  { region: 'Fine Leg', angleDeg: 215 },
  { region: 'Square Leg', angleDeg: 255 },
  { region: 'Deep Mid-Wicket', angleDeg: 295 },
  { region: 'Long On', angleDeg: 335 },
  { region: 'Long Off', angleDeg: 25 },
  { region: 'Extra Cover', angleDeg: 62 },
  { region: 'Point', angleDeg: 95 },
  { region: 'Third Man', angleDeg: 135 },
];

function buildShotMeta({ runsOffBat, isWicket, wicketType, extraType }) {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const pitchLength = isWicket && wicketType === 'bowled'
    ? 'Yorker'
    : pick(['Full', 'Good Length', 'Back of Length', 'Short']);
  const pitchLine = extraType === 'wide'
    ? 'Wide Outside Off'
    : pick(['Off Stump', 'Middle Stump', 'Leg Stump', 'Outside Off']);

  if (extraType === 'wide') {
    return {
      shotType: 'Leave / Wide',
      region: 'Keeper End',
      angleDeg: 180,
      distancePct: 18,
      pitchLength,
      pitchLine,
    };
  }

  if (isWicket) {
    const zone = pick(FIELD_REGIONS);
    const shotMap = {
      bowled: 'Clean Bowled',
      lbw: 'Trapped in Front',
      caught: 'Mistimed Loft',
      runout: 'Direct Hit Attempt',
      stumped: 'Beaten in Flight',
    };
    return {
      shotType: shotMap[wicketType] || 'Dismissal',
      region: wicketType === 'bowled' || wicketType === 'lbw' || wicketType === 'stumped' ? 'Stumps' : zone.region,
      angleDeg: wicketType === 'bowled' || wicketType === 'lbw' || wicketType === 'stumped' ? 180 : zone.angleDeg,
      distancePct: wicketType === 'caught' ? 58 : 14,
      pitchLength,
      pitchLine,
    };
  }

  if (runsOffBat === 6) {
    const zone = pick([FIELD_REGIONS[2], FIELD_REGIONS[3], FIELD_REGIONS[4], FIELD_REGIONS[5]]);
    return {
      shotType: pick(['Lofted Slog', 'Inside-Out Six', 'Pull Over Rope', 'Straight Drive Six']),
      region: zone.region,
      angleDeg: zone.angleDeg,
      distancePct: 96,
      pitchLength,
      pitchLine,
    };
  }

  if (runsOffBat === 4) {
    const zone = pick(FIELD_REGIONS);
    return {
      shotType: pick(['Cover Drive', 'Pull Shot', 'Square Cut', 'Flick to Rope', 'Sweep']),
      region: zone.region,
      angleDeg: zone.angleDeg,
      distancePct: 88,
      pitchLength,
      pitchLine,
    };
  }

  if (runsOffBat === 0) {
    return {
      shotType: pick(['Solid Defense', 'Watchful Leave', 'Back to Bowler']),
      region: 'Infield',
      angleDeg: pick([10, 350, 75, 285]),
      distancePct: 22,
      pitchLength,
      pitchLine,
    };
  }

  const zone = pick(FIELD_REGIONS);
  return {
    shotType: pick(['Push into Gap', 'Wristy Flick', 'Dab to Third', 'Drive']),
    region: zone.region,
    angleDeg: zone.angleDeg,
    distancePct: runsOffBat >= 2 ? 62 : 42,
    pitchLength,
    pitchLine,
  };
}
