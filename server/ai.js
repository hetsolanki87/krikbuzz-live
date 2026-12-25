import { config, resolveLlmProvider } from './config.js';

// ============================================================================
// 1. Chat Moderation (fast deterministic rules + optional LLM moderation)
// ============================================================================

const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|fucker|shit|bitch|bastard|asshole|cunt|dickhead|motherfucker|madarchod|behenchod|bhosdike|chutiya|gaandu|harami|kamina)\b/i,
  /\b(kill\s+yourself|kys|die\s+loser|i\s+will\s+kill|bomb\s+the|terrorist)\b/i,
  /\b(nigger|faggot|retard|slut|whore)\b/i,
  /(https?:\/\/[^\s]+\.(ru|tk|xyz|click|top)\b|free\s*crypto|win\s*iphone|whatsapp\s*me\s*for\s*betting|fixed\s*match\s*tips)/i,
];

function checkDeterministicModeration(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) {
    return { allowed: false, reason: 'Message cannot be empty.', category: 'empty' };
  }
  if (cleaned.length > 300) {
    return { allowed: false, reason: 'Message exceeds 300 character limit.', category: 'length' };
  }

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        allowed: false,
        reason: 'Message blocked by chat moderation for abusive or spam content.',
        category: 'abuse',
      };
    }
  }

  // Excessive shouting / repeated character spam (e.g., "AAAAAAAAAAAA")
  if (/(.)\1{11,}/.test(cleaned)) {
    return {
      allowed: false,
      reason: 'Message blocked for spam repetition.',
      category: 'spam',
    };
  }

  return { allowed: true };
}

// ============================================================================
// 2. Grounding & Numeric Verification Guardrail
// ============================================================================

/**
 * Collects every valid number present in the verified match facts so we can
 * verify that an LLM never fabricates or hallucinates a statistic.
 */
export function extractAllowedNumbers(facts) {
  const allowed = new Set(['0', '1', '2', '3', '4', '5', '6', '10', '11']);
  const walk = (val) => {
    if (val === null || val === undefined) return;
    if (typeof val === 'number' && Number.isFinite(val)) {
      allowed.add(String(val));
      allowed.add(String(Math.floor(val)));
      allowed.add(val.toFixed(1));
      allowed.add(val.toFixed(2));
      return;
    }
    if (typeof val === 'string') {
      const matches = val.match(/\d+(?:\.\d+)?/g);
      if (matches) {
        for (const m of matches) {
          allowed.add(m);
          if (m.includes('.')) {
            const [a, b] = m.split('.');
            allowed.add(a);
            allowed.add(b);
          }
        }
      }
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) walk(item);
      return;
    }
    if (typeof val === 'object') {
      for (const v of Object.values(val)) walk(v);
    }
  };
  walk(facts);
  return allowed;
}

export function verifyAnswerGrounding(answerText, facts) {
  if (!answerText || typeof answerText !== 'string') return false;
  const allowed = extractAllowedNumbers(facts);
  const nums = answerText.match(/\d+(?:\.\d+)?/g) || [];
  for (const num of nums) {
    if (!allowed.has(num)) {
      return false;
    }
  }
  return true;
}

// ============================================================================
// 3. External LLM HTTP Adapter (Gemini / Groq / OpenRouter / OpenAI)
// ============================================================================

async function callExternalLlm({ systemPrompt, userPrompt, maxTokens = 180, temperature = 0 }) {
  const provider = resolveLlmProvider();
  if (provider === 'local') return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        config.llm.geminiModel
      )}:generateContent?key=${encodeURIComponent(config.llm.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature, maxOutputTokens: maxTokens },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    }

    const endpoints = {
      groq: {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        key: config.llm.groqApiKey,
        model: config.llm.groqModel,
      },
      openrouter: {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        key: config.llm.openrouterApiKey,
        model: config.llm.openrouterModel,
      },
      openai: {
        url: 'https://api.openai.com/v1/chat/completions',
        key: config.llm.openaiApiKey,
        model: config.llm.openaiModel,
      },
    };

    const target = endpoints[provider];
    if (!target || !target.key) return null;

    const res = await fetch(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${target.key}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: target.model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// ============================================================================
// 4. Deterministic Grounded Generators (Ball Commentary, Ask Match, Summary)
// ============================================================================

function deterministicBallCommentary(ball) {
  const {
    overDisplay,
    bowler,
    batter,
    runsOffBat,
    extras,
    extraType,
    totalRuns,
    isWicket,
    wicketType,
    dismissedPlayer,
  } = ball;

  if (isWicket) {
    const outBatter = dismissedPlayer || batter;
    const kind =
      wicketType === 'runout'
        ? 'run out'
        : wicketType === 'lbw'
          ? 'trapped LBW'
          : wicketType === 'stumped'
            ? 'stumped'
            : wicketType === 'bowled'
              ? 'clean bowled'
              : 'caught';
    const extraNote = totalRuns > 0 ? ` (${totalRuns} run${totalRuns > 1 ? 's' : ''} added before the dismissal)` : '';
    return `${overDisplay}: WICKET! ${outBatter} is ${kind}${wicketType === 'runout' ? '' : ` off ${bowler}`}${extraNote}.`;
  }

  if (extraType === 'wide') {
    return `${overDisplay}: Wide ball from ${bowler} to ${batter}, ${extras} extra run${extras > 1 ? 's' : ''} conceded.`;
  }

  if (extraType === 'noball') {
    return `${overDisplay}: No-ball from ${bowler}! ${batter} adds ${totalRuns} total run${totalRuns > 1 ? 's' : ''} (${runsOffBat} off the bat).`;
  }

  if (extraType === 'legbye' || extraType === 'bye') {
    const label = extraType === 'legbye' ? 'leg bye' : 'bye';
    return `${overDisplay}: ${bowler} to ${batter}, ${extras} ${label}${extras > 1 ? 's' : ''} taken.`;
  }

  if (runsOffBat === 6) {
    return `${overDisplay}: SIX! ${batter} launches ${bowler} into the stands for 6 runs.`;
  }
  if (runsOffBat === 4) {
    return `${overDisplay}: FOUR! ${batter} finds the boundary off ${bowler} for 4 runs.`;
  }
  if (runsOffBat === 0) {
    return `${overDisplay}: Dot ball — ${bowler} keeps ${batter} quiet with 0 runs.`;
  }
  return `${overDisplay}: ${batter} takes ${runsOffBat} run${runsOffBat > 1 ? 's' : ''} off ${bowler}.`;
}

function findMentionedPlayer(q, facts) {
  const lower = q.toLowerCase();
  const batters = [];
  const bowlers = [];
  for (const inn of facts.innings) {
    for (const b of inn.batters) {
      if (lower.includes(b.name.toLowerCase()) || lower.includes(b.name.split(' ').pop().toLowerCase())) {
        batters.push({ ...b, innings: inn.innings });
      }
    }
    for (const bw of inn.bowlers) {
      if (lower.includes(bw.name.toLowerCase()) || lower.includes(bw.name.split(' ').pop().toLowerCase())) {
        bowlers.push({ ...bw, innings: inn.innings });
      }
    }
  }
  return { batters, bowlers };
}

function deterministicAnswerQuestion(question, facts) {
  const q = String(question || '').trim();
  const lower = q.toLowerCase();

  if (!q) {
    return {
      answer: 'Please enter a question about the current match.',
      grounded: true,
      refused: true,
      citations: [],
    };
  }

  if (facts.totalBallsRecorded === 0) {
    return {
      answer: `No balls have been bowled yet in ${facts.matchTitle} (Cycle ${facts.cycle}), so there are no recorded stats to answer that yet.`,
      grounded: true,
      refused: true,
      citations: [],
    };
  }

  // Explicit refusal patterns for things NOT in recorded ball-by-ball data
  const outOfScopePatterns = [
    /\b(weather|rain|temperature|humidity|forecast|pitch\s*report|toss\s*winner|umpire|crowd\s*size|attendance|salary|net\s*worth|auction|world\s*cup|ipl|test\s*match|tomorrow|next\s*match|betting|odds|predict\s*who\s*will\s*win|who\s*will\s*win|stock|bitcoin|recipe)\b/i,
  ];
  for (const pattern of outOfScopePatterns) {
    if (pattern.test(lower)) {
      return {
        answer:
          "I can't answer that because it isn't in the recorded ball-by-ball data for this match. Ask me about scores, batters, bowlers, overs, wickets, extras, or run rates.",
        grounded: true,
        refused: true,
        citations: [],
      };
    }
  }

  // Specific over lookup: e.g. "over 2" or "over 1 of innings 2"
  const overMatch = lower.match(/\bover\s*(\d+)\b/);
  if (overMatch) {
    const reqOver = Number.parseInt(overMatch[1], 10);
    const innMatch = lower.match(/\binnings\s*(1|2)\b/);
    const targetInnNum = innMatch ? Number.parseInt(innMatch[1], 10) : facts.currentInnings;
    const inn = facts.innings.find((i) => i.innings === targetInnNum);
    const overSummary = inn?.oversSummary.find((o) => o.over === reqOver);
    if (!overSummary) {
      return {
        answer: `Over ${reqOver} of innings ${targetInnNum} has not started yet in the current match data.`,
        grounded: true,
        refused: true,
        citations: [`Innings ${targetInnNum}`],
      };
    }
    const sequence = overSummary.balls.map((b) => b.label).join(', ');
    return {
      answer: `Innings ${targetInnNum}, Over ${reqOver} (${inn.battingTeam.shortName}): ${overSummary.runs} run${overSummary.runs === 1 ? '' : 's'} and ${overSummary.wickets} wicket${overSummary.wickets === 1 ? '' : 's'} across ${overSummary.legalBalls} legal ball${overSummary.legalBalls === 1 ? '' : 's'} [${sequence}].`,
      grounded: true,
      refused: false,
      citations: [`Innings ${targetInnNum} Over ${reqOver}`],
    };
  }

  // Player-specific stats
  const mentioned = findMentionedPlayer(q, facts);
  if (mentioned.batters.length > 0 || mentioned.bowlers.length > 0) {
    const parts = [];
    for (const b of mentioned.batters) {
      parts.push(
        `${b.name} (Innings ${b.innings}): ${b.runs} runs off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes, SR ${b.strikeRate}, ${b.dismissal})`
      );
    }
    for (const bw of mentioned.bowlers) {
      parts.push(
        `${bw.name} bowling (Innings ${bw.innings}): ${bw.wickets}/${bw.runs} in ${bw.overs} overs (Econ ${bw.economy})`
      );
    }
    return {
      answer: parts.join('. ') + '.',
      grounded: true,
      refused: false,
      citations: ['Player Scorecard'],
    };
  }

  // Top scorer
  if (/\b(top\s*scorer|highest\s*scorer|most\s*runs|leading\s*scorer|best\s*batter|best\s*batsman)\b/i.test(lower)) {
    const ts = facts.topScorer;
    if (!ts) {
      return {
        answer: 'No batter has recorded runs yet in this match.',
        grounded: true,
        refused: true,
        citations: [],
      };
    }
    return {
      answer: `The top scorer so far is ${ts.name} (${ts.team.shortName}) with ${ts.runs} runs off ${ts.balls} balls (${ts.fours} fours, ${ts.sixes} sixes, SR ${ts.strikeRate}).`,
      grounded: true,
      refused: false,
      citations: [`Innings ${ts.innings} Batting`],
    };
  }

  // Top wicket-taker / best bowler
  if (/\b(top\s*wicket|most\s*wickets|leading\s*wicket|best\s*bowler|highest\s*wickets)\b/i.test(lower)) {
    const tw = facts.topWicketTaker;
    if (!tw) {
      return {
        answer: 'No bowlers have recorded deliveries yet in this match.',
        grounded: true,
        refused: true,
        citations: [],
      };
    }
    return {
      answer: `${tw.name} (${tw.team.shortName}) leads the bowling with ${tw.wickets} wicket${tw.wickets === 1 ? '' : 's'} for ${tw.runs} runs in ${tw.overs} overs (Econ ${tw.economy}).`,
      grounded: true,
      refused: false,
      citations: [`Innings ${tw.innings} Bowling`],
    };
  }

  // Best economy
  if (/\b(best\s*economy|most\s*economical|lowest\s*economy)\b/i.test(lower)) {
    if (!facts.bestEconomy) {
      return {
        answer: 'No bowler has completed a full over (6 legal balls) yet to rank economy.',
        grounded: true,
        refused: true,
        citations: [],
      };
    }
    const be = facts.bestEconomy;
    return {
      answer: `${be.name} has the best economy rate among bowlers with at least 1 over bowled: ${be.economy} (${be.runs} runs in ${be.overs} overs, ${be.wickets} wickets).`,
      grounded: true,
      refused: false,
      citations: [`Innings ${be.innings} Bowling`],
    };
  }

  // Most sixes / fours / boundaries
  if (/\b(most\s*sixes|how\s*many\s*sixes|sixes)\b/i.test(lower)) {
    const ms = facts.mostSixes;
    return {
      answer: `Total sixes in the match: ${facts.totals.sixes}.${ms && ms.sixes > 0 ? ` Most sixes by a batter: ${ms.name} with ${ms.sixes}.` : ' No sixes have been hit yet.'}`,
      grounded: true,
      refused: false,
      citations: ['Boundary Stats'],
    };
  }

  if (/\b(most\s*fours|how\s*many\s*fours|fours|boundaries)\b/i.test(lower)) {
    const mf = facts.mostFours;
    return {
      answer: `Match boundaries: ${facts.totals.fours} fours and ${facts.totals.sixes} sixes.${mf && mf.fours > 0 ? ` Most fours: ${mf.name} with ${mf.fours}.` : ''}`,
      grounded: true,
      refused: false,
      citations: ['Boundary Stats'],
    };
  }

  // Extras
  if (/\bextras?\b|\bwides?\b|\bno\s*balls?\b/i.test(lower)) {
    const inn = facts.innings[facts.currentInnings - 1];
    return {
      answer: `Total extras across the match: ${facts.totals.extras}. In innings ${inn.innings} (${inn.battingTeam.shortName}): ${inn.extras.total} extras (${inn.extras.wide} wides, ${inn.extras.noball} no-balls, ${inn.extras.bye} byes, ${inn.extras.legbye} leg-byes).`,
      grounded: true,
      refused: false,
      citations: [`Innings ${inn.innings} Extras`],
    };
  }

  // Target / chase / required run rate
  if (/\b(target|need|needed|chase|required\s*run\s*rate|rrr)\b/i.test(lower)) {
    if (facts.target === null) {
      const inn1 = facts.innings[0];
      return {
        answer: `Innings 1 is still in progress (${inn1.battingTeam.shortName} ${inn1.runs}/${inn1.wickets} in ${inn1.overs} overs), so a chase target has not been set yet.`,
        grounded: true,
        refused: false,
        citations: ['Innings 1'],
      };
    }
    if (facts.status === 'completed') {
      return {
        answer: `The chase is complete. Target was ${facts.target}. Result: ${facts.result}.`,
        grounded: true,
        refused: false,
        citations: ['Match Result'],
      };
    }
    return {
      answer: `${facts.activeScore.battingTeam.shortName} need ${facts.runsNeeded} runs from ${facts.ballsRemaining} balls to reach the target of ${facts.target} (Required RR: ${facts.requiredRunRate ?? 'N/A'}, Current RR: ${facts.activeScore.runRate}).`,
      grounded: true,
      refused: false,
      citations: ['Chase Equation'],
    };
  }

  // Fall of wickets / wickets
  if (/\b(wickets?|out|dismissed|fall\s*of\s*wickets)\b/i.test(lower)) {
    const inn = facts.innings[facts.currentInnings - 1];
    if (inn.fallOfWickets.length === 0) {
      return {
        answer: `${inn.battingTeam.shortName} have lost 0 wickets so far in innings ${inn.innings} (${inn.runs}/${inn.wickets} in ${inn.overs} overs).`,
        grounded: true,
        refused: false,
        citations: [`Innings ${inn.innings}`],
      };
    }
    const fowText = inn.fallOfWickets
      .map((w) => `${w.wicket}-${w.runs} (${w.player}, ${w.over})`)
      .join('; ');
    return {
      answer: `Innings ${inn.innings} wickets (${inn.wickets} total): ${fowText}.`,
      grounded: true,
      refused: false,
      citations: [`Innings ${inn.innings} Fall of Wickets`],
    };
  }

  // Last ball / recent balls
  if (/\b(last\s*ball|recent|latest|previous\s*ball)\b/i.test(lower)) {
    const last = facts.recentBalls[facts.recentBalls.length - 1];
    if (!last) {
      return {
        answer: 'No recent deliveries recorded yet.',
        grounded: true,
        refused: true,
        citations: [],
      };
    }
    return {
      answer: `Latest delivery (seq ${last.seq}, Innings ${last.innings} ${last.overDisplay}): ${last.bowler} to ${last.batter} — ${last.label} (${last.totalRuns} run${last.totalRuns === 1 ? '' : 's'}${last.isWicket ? ', WICKET' : ''}).`,
      grounded: true,
      refused: false,
      citations: [`Ball seq ${last.seq}`],
    };
  }

  // Score / status / summary / run rate / who is batting
  if (/\b(score|scorecard|status|summary|run\s*rate|batting|bowling|crease|who\s*is\s*winning|result)\b/i.test(lower)) {
    const inn1 = facts.innings[0];
    const inn2 = facts.innings[1];
    const parts = [
      `${inn1.battingTeam.shortName}: ${inn1.runs}/${inn1.wickets} (${inn1.overs} ov, RR ${inn1.runRate})`,
    ];
    if (inn2.legalBalls > 0 || inn2.runs > 0 || facts.currentInnings === 2) {
      parts.push(
        `${inn2.battingTeam.shortName}: ${inn2.runs}/${inn2.wickets} (${inn2.overs} ov, RR ${inn2.runRate})`
      );
    }
    if (facts.result) parts.push(`Result: ${facts.result}`);
    else if (facts.target !== null) {
      parts.push(`Need ${facts.runsNeeded} off ${facts.ballsRemaining} balls (Target ${facts.target})`);
    }
    return {
      answer: parts.join(' | ') + '.',
      grounded: true,
      refused: false,
      citations: ['Live Scorecard'],
    };
  }

  // Default refusal for unrecognized / unanswerable questions so we NEVER invent stats
  return {
    answer:
      "I can only answer questions directly supported by the stored match data (such as current score, top scorer, top wicket-taker, over breakdowns, player stats, run rate, extras, or target). I don't have recorded match data to answer that question.",
    grounded: true,
    refused: true,
    citations: [],
  };
}

// ============================================================================
// 5. Public AI Service
// ============================================================================

export function createAiService() {
  return {
    get provider() {
      return resolveLlmProvider();
    },

    async moderateChat(text) {
      const quick = checkDeterministicModeration(text);
      if (!quick.allowed) return quick;

      // If an external LLM is configured, perform a subtle semantic toxicity check too
      if (resolveLlmProvider() !== 'local') {
        const verdict = await callExternalLlm({
          systemPrompt:
            'You are a strict sports chat moderator. Reply ONLY with JSON {"allowed":true} or {"allowed":false,"reason":"..."}. Block hate speech, slurs, harassment, threats, explicit sexual content, or scam links. Allow normal cricket cheering, banter, and criticism of players/umpires.',
          userPrompt: `Chat message: ${JSON.stringify(text)}`,
          maxTokens: 60,
          temperature: 0,
        });
        if (verdict) {
          try {
            const jsonMatch = verdict.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              const parsed = JSON.parse(jsonMatch[0]);
              if (parsed.allowed === false) {
                return {
                  allowed: false,
                  reason: parsed.reason || 'Message flagged by AI moderation.',
                  category: 'llm_moderation',
                };
              }
            }
          } catch {
            // Fall through to deterministic pass
          }
        }
      }

      return { allowed: true };
    },

    async generateBallCommentary(ball) {
      const fallback = deterministicBallCommentary(ball);
      if (resolveLlmProvider() === 'local') {
        return fallback;
      }

      const ballFacts = {
        overDisplay: ball.overDisplay,
        innings: ball.innings,
        batter: ball.batter,
        bowler: ball.bowler,
        runsOffBat: ball.runsOffBat,
        extras: ball.extras,
        extraType: ball.extraType,
        totalRuns: ball.totalRuns,
        isWicket: ball.isWicket,
        wicketType: ball.wicketType,
        dismissedPlayer: ball.dismissedPlayer,
      };

      const generated = await callExternalLlm({
        systemPrompt:
          'You are a live cricket ball-by-ball commentator. Write ONE crisp, vivid sentence (max 22 words) describing ONLY the delivery in BALL_DATA. Never invent shot names, fielder names, speeds, or numbers not in BALL_DATA.',
        userPrompt: `BALL_DATA: ${JSON.stringify(ballFacts)}`,
        maxTokens: 70,
        temperature: 0.2,
      });

      if (!generated) return fallback;
      // Grounding check on numbers in commentary
      if (!verifyAnswerGrounding(generated, ballFacts)) {
        return fallback;
      }
      return generated.replace(/\s+/g, ' ').trim();
    },

    async askMatch(question, facts) {
      const deterministic = deterministicAnswerQuestion(question, facts);

      // If deterministic guardrail flagged it as empty/out-of-scope, never call LLM
      if (deterministic.refused && facts.totalBallsRecorded === 0) {
        return deterministic;
      }
      if (deterministic.refused && /\b(weather|rain|salary|auction|world\s*cup|ipl|betting|odds|stock|bitcoin|recipe)\b/i.test(question)) {
        return deterministic;
      }

      if (resolveLlmProvider() === 'local') {
        return deterministic;
      }

      const compactFacts = {
        matchTitle: facts.matchTitle,
        status: facts.status,
        result: facts.result,
        currentInnings: facts.currentInnings,
        target: facts.target,
        runsNeeded: facts.runsNeeded,
        ballsRemaining: facts.ballsRemaining,
        requiredRunRate: facts.requiredRunRate,
        totals: facts.totals,
        topScorer: facts.topScorer,
        topWicketTaker: facts.topWicketTaker,
        mostSixes: facts.mostSixes,
        mostFours: facts.mostFours,
        bestEconomy: facts.bestEconomy,
        innings: facts.innings.map((inn) => ({
          innings: inn.innings,
          team: inn.battingTeam.shortName,
          runs: inn.runs,
          wickets: inn.wickets,
          overs: inn.overs,
          runRate: inn.runRate,
          extras: inn.extras,
          batters: inn.batters,
          bowlers: inn.bowlers,
          oversSummary: inn.oversSummary.map((o) => ({
            over: o.over,
            runs: o.runs,
            wickets: o.wickets,
            legalBalls: o.legalBalls,
          })),
          fallOfWickets: inn.fallOfWickets,
        })),
        recentBalls: facts.recentBalls,
      };

      const llmAnswer = await callExternalLlm({
        systemPrompt:
          'You are Krikbuzz Match Analyst. Answer the question using ONLY the JSON FACTS provided. Never invent, estimate, or recall any numbers, players, or historical facts not in FACTS. If FACTS do not contain enough data to answer, clearly refuse and state what data is missing. Reply concisely in 1-2 sentences.',
        userPrompt: `FACTS: ${JSON.stringify(compactFacts)}\nQUESTION: ${question}`,
        maxTokens: 160,
        temperature: 0,
      });

      if (llmAnswer && verifyAnswerGrounding(llmAnswer, compactFacts)) {
        return {
          answer: llmAnswer,
          grounded: true,
          refused: false,
          citations: ['Verified Match Facts'],
          provider: resolveLlmProvider(),
        };
      }

      return { ...deterministic, provider: 'grounded-fallback' };
    },

    async generateInningsSummary(inn, scorecard) {
      const topBat = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
      const topBowl = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
      const bigOver = [...inn.oversSummary].sort((a, b) => b.runs - a.runs)[0];

      const highlights = [];
      highlights.push(
        `${inn.battingTeam.name} posted ${inn.runs}/${inn.wickets} in ${inn.overs} overs at ${inn.runRate} RPO (${inn.fours} fours, ${inn.sixes} sixes).`
      );
      if (topBat) {
        highlights.push(
          `Batting stand-out: ${topBat.name} scored ${topBat.runs} off ${topBat.balls} balls (SR ${topBat.strikeRate}).`
        );
      } else {
        highlights.push(`Total extras conceded by ${inn.bowlingTeam.shortName}: ${inn.extras.total}.`);
      }
      if (topBowl) {
        highlights.push(
          `Bowling impact: ${topBowl.name} returned ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs${bigOver ? `; biggest over yielded ${bigOver.runs} runs (Over ${bigOver.over})` : ''}.`
        );
      } else {
        highlights.push(`Extras breakdown: ${inn.extras.total} total extras.`);
      }

      const fallbackSummary =
        inn.innings === 1
          ? `End of Innings 1: ${inn.battingTeam.shortName} finish on ${inn.runs}/${inn.wickets} (${inn.overs} ov).${scorecard.target !== null ? ` Target set: ${scorecard.target}.` : ''}`
          : `End of Innings 2: ${inn.battingTeam.shortName} finish on ${inn.runs}/${inn.wickets} (${inn.overs} ov). ${scorecard.result || ''}`.trim();

      if (resolveLlmProvider() === 'local') {
        return { summary: fallbackSummary, highlights: highlights.slice(0, 3) };
      }

      const facts = {
        innings: inn.innings,
        team: inn.battingTeam.name,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: inn.overs,
        runRate: inn.runRate,
        fours: inn.fours,
        sixes: inn.sixes,
        topBatter: topBat || null,
        topBowler: topBowl || null,
        biggestOver: bigOver ? { over: bigOver.over, runs: bigOver.runs } : null,
        target: inn.innings === 1 ? inn.runs + 1 : scorecard.target,
        result: scorecard.result,
      };

      const raw = await callExternalLlm({
        systemPrompt:
          'Summarize this cricket innings strictly from FACTS. Return JSON {"summary":"...","highlights":["...","...","..."]} with exactly 3 factual highlights and zero invented numbers.',
        userPrompt: `FACTS: ${JSON.stringify(facts)}`,
        maxTokens: 220,
        temperature: 0,
      });

      if (raw) {
        try {
          const match = raw.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            if (
              typeof parsed.summary === 'string' &&
              Array.isArray(parsed.highlights) &&
              parsed.highlights.length === 3 &&
              verifyAnswerGrounding(parsed.summary + ' ' + parsed.highlights.join(' '), facts)
            ) {
              return { summary: parsed.summary, highlights: parsed.highlights };
            }
          }
        } catch {
          // Fall back to verified summary
        }
      }

      return { summary: fallbackSummary, highlights: highlights.slice(0, 3) };
    },
  };
}
