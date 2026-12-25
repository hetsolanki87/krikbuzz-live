import test from 'node:test';
import assert from 'node:assert/strict';
import { createAiService, verifyAnswerGrounding } from '../server/ai.js';
import { buildMatchFacts, computeScorecard } from '../server/cricket.js';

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

const SAMPLE_BALLS = [
  {
    seq: 1,
    innings: 1,
    over: 1,
    overDisplay: '0.1',
    legal: true,
    runsOffBat: 6,
    extras: 0,
    extraType: null,
    totalRuns: 6,
    isWicket: false,
    batter: 'Rohit Sharma',
    nonStriker: 'Yashasvi Jaiswal',
    nextStriker: 'Rohit Sharma',
    nextNonStriker: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
    label: '6',
  },
  {
    seq: 2,
    innings: 1,
    over: 1,
    overDisplay: '0.2',
    legal: true,
    runsOffBat: 0,
    extras: 0,
    extraType: null,
    totalRuns: 0,
    isWicket: true,
    wicketType: 'caught',
    dismissedPlayer: 'Rohit Sharma',
    batter: 'Rohit Sharma',
    nonStriker: 'Yashasvi Jaiswal',
    nextStriker: 'Virat Kohli',
    nextNonStriker: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
    label: 'W',
  },
];

test('verifyAnswerGrounding catches invented numbers and allows verified facts', () => {
  const scorecard = computeScorecard(DEMO_META, SAMPLE_BALLS);
  const facts = buildMatchFacts(scorecard, SAMPLE_BALLS);

  assert.equal(
    verifyAnswerGrounding('Rohit Sharma scored 6 runs off 2 balls.', facts),
    true
  );
  // 147 is NOT in match facts -> must fail grounding check
  assert.equal(
    verifyAnswerGrounding('Rohit Sharma scored 147 runs off 50 balls.', facts),
    false
  );
});

test('askMatch answers grounded queries and refuses out-of-scope questions', async () => {
  const ai = createAiService();
  const scorecard = computeScorecard(DEMO_META, SAMPLE_BALLS);
  const facts = buildMatchFacts(scorecard, SAMPLE_BALLS);

  const topScorerRes = await ai.askMatch('Who is the top scorer?', facts);
  assert.equal(topScorerRes.refused, false);
  assert.match(topScorerRes.answer, /Rohit Sharma/);
  assert.match(topScorerRes.answer, /6 runs/);

  const wicketRes = await ai.askMatch('Who has the most wickets?', facts);
  assert.equal(wicketRes.refused, false);
  assert.match(wicketRes.answer, /Mitchell Starc/);
  assert.match(wicketRes.answer, /1 wicket/);

  const weatherRes = await ai.askMatch('What will the weather be like tomorrow?', facts);
  assert.equal(weatherRes.refused, true);

  const emptyFacts = buildMatchFacts(computeScorecard(DEMO_META, []), []);
  const emptyRes = await ai.askMatch('Who is the top scorer?', emptyFacts);
  assert.equal(emptyRes.refused, true);
});

test('moderateChat allows cricket banter and blocks abusive/spam messages', async () => {
  const ai = createAiService();

  const ok = await ai.moderateChat('What a massive six by Rohit!! Come on India!');
  assert.equal(ok.allowed, true);

  const abusive = await ai.moderateChat('You are a fucking idiot umpire');
  assert.equal(abusive.allowed, false);

  const spam = await ai.moderateChat('AAAAAAAAAAAAAAAAAAAA');
  assert.equal(spam.allowed, false);
});

test('generateInningsSummary returns exactly 3 grounded highlights', async () => {
  const ai = createAiService();
  const scorecard = computeScorecard(DEMO_META, SAMPLE_BALLS);
  const summary = await ai.generateInningsSummary(scorecard.innings[0], scorecard);

  assert.equal(typeof summary.summary, 'string');
  assert.equal(summary.highlights.length, 3);
  assert.equal(
    verifyAnswerGrounding(summary.summary + ' ' + summary.highlights.join(' '), scorecard),
    true
  );
});
