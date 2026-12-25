import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketForRuns,
  calculateRunRate,
  canPredictOver,
  computeScorecard,
  computeWinProbability,
  formatOvers,
  scorePrediction,
} from '../server/cricket.js';

const DEMO_META = {
  id: 'demo',
  title: 'India vs Australia',
  shortTitle: 'IND vs AUS',
  teamA: { name: 'India', shortName: 'IND', color: '#1d4ed8' },
  teamB: { name: 'Australia', shortName: 'AUS', color: '#eab308' },
  venue: 'Wankhede',
  format: 'T5 Live',
  maxOvers: 5,
  maxWickets: 10,
  cycle: 1,
};

test('formatOvers and calculateRunRate count legal balls only', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(11), '1.5');
  assert.equal(calculateRunRate(12, 6), 12);
  assert.equal(calculateRunRate(15, 10), 9);
  assert.equal(calculateRunRate(0, 0), 0);
});

test('computeScorecard ignores wides/noballs in overs and tracks runs/wickets accurately', () => {
  const balls = [
    {
      seq: 1,
      innings: 1,
      over: 1,
      overDisplay: '0.1',
      legal: true,
      runsOffBat: 4,
      extras: 0,
      extraType: null,
      totalRuns: 4,
      isWicket: false,
      batter: 'Rohit Sharma',
      nonStriker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc',
      label: '4',
    },
    {
      seq: 2,
      innings: 1,
      over: 1,
      overDisplay: '0.2wd',
      legal: false,
      runsOffBat: 0,
      extras: 1,
      extraType: 'wide',
      totalRuns: 1,
      isWicket: false,
      batter: 'Rohit Sharma',
      nonStriker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc',
      label: 'wd',
    },
    {
      seq: 3,
      innings: 1,
      over: 1,
      overDisplay: '0.2',
      legal: true,
      runsOffBat: 0,
      extras: 0,
      extraType: null,
      totalRuns: 0,
      isWicket: true,
      wicketType: 'bowled',
      dismissedPlayer: 'Rohit Sharma',
      batter: 'Rohit Sharma',
      nonStriker: 'Yashasvi Jaiswal',
      nextStriker: 'Virat Kohli',
      nextNonStriker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc',
      label: 'W',
    },
  ];

  const sc = computeScorecard(DEMO_META, balls);
  assert.equal(sc.activeScore.runs, 5);
  assert.equal(sc.activeScore.wickets, 1);
  assert.equal(sc.activeScore.legalBalls, 2);
  assert.equal(sc.activeScore.overs, '0.2');
  assert.equal(sc.activeScore.runRate, 15);
  assert.equal(sc.startedOvers, 1);
  assert.equal(sc.nextPredictableOver, 2);
  assert.equal(sc.innings[0].batters[0].runs, 4);
  assert.equal(sc.innings[0].batters[0].balls, 2); // wide didn't count as ball faced
  assert.equal(sc.innings[0].batters[0].out, true);
});

test('prediction buckets and scoring award 10 exact, 3 adjacent, 0 non-adjacent', () => {
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');

  assert.deepEqual(scorePrediction('6-10', 8), {
    points: 10,
    outcome: 'exact',
    actualBucket: '6-10',
  });
  assert.deepEqual(scorePrediction('0-5', 7), {
    points: 3,
    outcome: 'adjacent',
    actualBucket: '6-10',
  });
  assert.deepEqual(scorePrediction('11+', 9), {
    points: 3,
    outcome: 'adjacent',
    actualBucket: '6-10',
  });
  assert.deepEqual(scorePrediction('0-5', 14), {
    points: 0,
    outcome: 'miss',
    actualBucket: '11+',
  });
});

test('canPredictOver locks started overs and past innings', () => {
  const sc = {
    maxOvers: 5,
    status: 'live',
    currentInnings: 1,
    startedOvers: 1,
  };
  assert.equal(canPredictOver(sc, 1, 1).allowed, false);
  assert.equal(canPredictOver(sc, 1, 2).allowed, true);
  assert.equal(canPredictOver(sc, 2, 1).allowed, true);
  assert.equal(canPredictOver(sc, 1, 6).allowed, false);
});

test('computeWinProbability stays bounded 0-100 and resolves 100/0 on chase completion', () => {
  const teamA = { shortName: 'IND' };
  const teamB = { shortName: 'AUS' };
  const liveProb = computeWinProbability({
    maxOvers: 5,
    maxWickets: 10,
    status: 'live',
    currentInnings: 2,
    inn1: { battingTeam: teamA, bowlingTeam: teamB, runs: 50, wickets: 2, legalBalls: 30 },
    inn2: { battingTeam: teamB, bowlingTeam: teamA, runs: 42, wickets: 1, legalBalls: 18 },
    target: 51,
  });
  assert.equal(liveProb.teamA + liveProb.teamB, 100);
  assert.ok(liveProb.teamB > liveProb.teamA);

  const doneProb = computeWinProbability({
    maxOvers: 5,
    maxWickets: 10,
    status: 'completed',
    currentInnings: 2,
    inn1: { battingTeam: teamA, bowlingTeam: teamB, runs: 50, wickets: 2, legalBalls: 30 },
    inn2: { battingTeam: teamB, bowlingTeam: teamA, runs: 52, wickets: 2, legalBalls: 25 },
    target: 51,
  });
  assert.equal(doneProb.teamA, 0);
  assert.equal(doneProb.teamB, 100);
});
