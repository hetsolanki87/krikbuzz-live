# Krikbuzz Live — Architecture & Walkthrough Notes

## 1. System Overview

```
┌───────────────┐        HTTP/REST + WS /ws?matchId=&since=        ┌──────────────────────────┐
│ Mobile / Web  │ ◄──────────────────────────────────────────────► │ Express + wsHub (Hub 1)  │
│ React + PWA   │                                                  │  - Replay & Live Fan-out │
└───────────────┘                                                  └────────────┬─────────────┘
                                                                                │
                                                                   Redis Pub/Sub (krikbuzz:match:*)
                                                                                │
┌───────────────────────────┐    Async Non-blocking Queue          ┌────────────▼─────────────┐
│ AI Service (server/ai.js) │ ◄─────────────────────────────────── │ MatchService & Simulator │
│ - Ball Commentary         │                                      │ - SQLite (WAL) Ledger    │
│ - Grounded Ask + Verifier │                                      │ - Prediction Scorer      │
│ - Chat Moderation (422)   │                                      └──────────────────────────┘
└───────────────────────────┘
```

## 2. How a Reconnecting Fan Gets Missed Balls Without Gaps or Duplicates

1. Every client maintains `lastSeq` (the highest `seq` received so far) and connects to `/ws?matchId=demo&since=<lastSeq>` (or polls `GET /api/matches/demo/balls?since=<lastSeq>`).
2. Inside `server/wsHub.js`, the server **subscribes the socket to `pubsub` in buffering mode BEFORE querying SQLite**. Any live delivery arriving while replay is running goes into a per-client `buffer`.
3. The server queries `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` and emits each missed ball in strict ascending `seq` order, updating `clientState.lastSentSeq`.
4. The server sends a `sync` frame with the latest scorecard, then drains `clientState.buffer` — skipping any buffered event with `seq <= clientState.lastSentSeq` — before switching the socket to live streaming.
5. Even when the `demo` match finishes both innings and loops to a new match (`cycle` increments), **`seq` never resets to 0**, so `since=<lastSeq>` remains monotonically valid forever.

## 3. How We Stop the AI From Inventing Stats

1. **Zero free-form memory**: `buildMatchFacts()` computes an exact JSON fact sheet directly from the cycle's persisted ball rows (`runs`, `wickets`, `legalBalls`, `batters`, `bowlers`, `oversSummary`, `fallOfWickets`, `extras`).
2. **Pre-LLM scope gate**: Out-of-scope questions (weather, betting odds, historical tournaments, empty match state) are refused deterministically before any LLM call.
3. **Temperature 0 + strict system instruction**: External LLMs (Gemini, Groq, OpenRouter, OpenAI) are instructed to use only values in `FACTS` and refuse anything missing.
4. **Post-generation numeric verification (`verifyAnswerGrounding`)**: Every numeric token (`\d+(?:\.\d+)?`) in the generated response is checked against `extractAllowedNumbers(facts)`. If the model hallucinates any unverified number, the answer is discarded and replaced by the verified deterministic answer from `server/ai.js`.
5. **Non-blocking commentary**: `bowlNextBall()` persists and fans out the ball immediately, then triggers `generateBallCommentary()` asynchronously so LLM latency never delays live score delivery.

## 4. What Breaks First at 100,000 Concurrent Fans (and How to Scale)

If traffic jumped from 50 to **100,000 concurrent fans**, the bottlenecks fail in this order:

1. **Single-Process File Descriptors & WebSocket Fan-out Bandwidth/CPU**:
   - One Node process holding 100k TLS/WS sockets hits OS `ulimit`/ephemeral port limits and event-loop serialization pressure when writing 100k frames per ball.
   - *Mitigation*: Terminate TLS at a load balancer/edge (Nginx/Envoy/Cloudflare), horizontally shard `wsHub` across N stateless edge instances subscribed to **Redis Pub/Sub** (already implemented in `server/pubsub.js`), and pre-serialize each broadcast frame once per instance.
2. **SQLite Single-Writer Lock Under Write Bursts**:
   - SQLite WAL handles reads well, but 100k fans sending predictions and chat simultaneously serialize on a single writer lock.
   - *Mitigation*: Move persistent state to **PostgreSQL** with connection pooling (PgBouncer), keep Redis for sliding-window chat rate-limiting and hot match snapshots, and run a single leader/queue for ball ingestion.
3. **Reconnect "Thundering Herd" Replay Storm**:
   - If a CDN or network blip drops 50k mobile clients simultaneously, all 50k reconnect with `?since=N` at the same second and slam the DB.
   - *Mitigation*: Client-side **exponential backoff + random jitter** on WS reconnect, plus caching the last `K` balls (e.g., last 50 balls) in **Redis Streams / Sorted Set** so edge hubs serve replays straight from memory without hitting Postgres.
4. **Synchronous LLM Rate Limits on "Ask the Match" & Moderation**:
   - Calling an external LLM API on every chat message or repeated fan question ("who is top scorer?") hits provider RPM/TPM quotas fast.
   - *Mitigation*: Keep fast local rule pre-filtering for moderation, cache identical/normalized `ask` answers in Redis per `seq` (invalidated only when a new ball lands), and generate ball commentary once centrally per ball rather than per fan.
