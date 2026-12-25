# Krikbuzz Live — Real-Time Cricket Match Centre

Mobile-first live cricket match centre with sub-second WebSocket fan-out, gap-free reconnect replay, over-bucket predictions & live leaderboard, AI-moderated fan chat, grounded commentary & Q&A ("Ask the Match"), and an always-live looping demo match (`demo`).

---

## Features Implemented

### Mandatory (M1–M7)
- **M1 Auth & Roles**: Email/password signup & login (`scrypt` password hashing + HMAC-SHA256 Bearer tokens). `fan` and `admin` roles are enforced server-side; public signup always issues `fan`.
- **M2 Live Feed & Scorecard**: Every delivery is persisted in SQLite with a strictly increasing integer `seq`. Scoreboard computes runs, wickets, overs (legal balls only — wides/no-balls do not increment overs), CRR, target, and RRR accurately to the ball.
- **M3 Realtime & Replay**: Native WebSocket hub at `/ws?matchId=<id>&since=<seq>` replays all missed balls in strict `seq` order while buffering concurrent live events to eliminate gaps or duplicates, then streams live balls in `< 20ms` across 50+ concurrent clients.
- **M4 Predictions & Leaderboard**: Fans predict the next over's runs (`0-5`, `6-10`, `11+`). Predictions lock as soon as the first delivery of that over is bowled, DB unique constraints prevent double predictions, and completed overs auto-score (`10` pts exact, `3` pts adjacent) and broadcast leaderboard updates.
- **M5 Fan Chat**: Real-time match chat with sliding-window rate limiting (`5` messages / `10s` → HTTP `429`) and AI/rule moderation blocking abuse & spam (HTTP `422`).
- **M6 Grounded AI**:
  - **Ball-by-ball commentary** generated asynchronously from the single ball payload so it never blocks the live ball stream.
  - **Ask the Match** answers stats questions strictly from persisted SQLite ball data, runs a numeric grounding check against verified match facts, and explicitly refuses out-of-scope questions (never inventing numbers).
- **M7 Product Quality**: Mobile-first dark stadium UI with bottom navigation, desktop two-column dashboard, loading skeletons, empty/error states, ARIA live regions, and keyboard accessibility.

### Good to Have & Bonus & Unique Features
- **Virtual Stadium & Crowd Energy Meter**: Live fan reactions (`six`, `four`, `wicket`, `applause` via `POST /api/matches/:id/reactions`) drive a real-time `0–100%` stadium atmosphere meter (`Calm` → `Buzzing` → `Electric` → `Roaring Stadium`) broadcast via WebSocket.
- **Win Probability & Momentum Tracker**: Real-time win probability split bar and ball-by-ball SVG momentum curve computed from exact match resources and run rates.
- **Ball Impact Visualizer**: Top-down SVG cricket ground showing wagon-wheel shot vectors, pitch length/line, fielding region, and shot type after every delivery.
- **G1 Horizontal Scaling**: Built-in Redis Pub/Sub adapter (`server/pubsub.js`) enabled via `REDIS_URL` so multiple server instances share WebSocket broadcasts without double-delivery.
- **G2 Innings Summary**: Automatically generates a 3-highlight AI innings summary when Innings 1 or 2 concludes.
- **PWA Offline Scorecard**: `manifest.json` + `sw.js` + `localStorage` snapshot cache for viewing the latest scorecard offline.
- **Wicket Push Notifications**: Browser Notification API opt-in toggle ("Wicket Alerts") + live wicket toast banner.
- **Voice "Ask the Match"**: Microphone button powered by the Web Speech API (`SpeechRecognition`).

---

## Quick Start

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3000`. The always-live `demo` match (India vs Australia) bowls a delivery every `2.5s` and loops automatically forever while preserving monotonically increasing `seq` numbers.

### Development Mode (Hot Reload)
```bash
npm run dev
```
- API & WebSocket Server: `http://localhost:3000`
- Vite Frontend Dev Server: `http://localhost:5173` (proxies `/api` and `/ws` to `:3000`)

### Seeded Admin Credentials (Dev Default)
- **Email**: `admin@krikbuzz.live`
- **Password**: `Admin@12345`
(Override via `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`.)

---

## API Contract

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (role: `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/matches` | Public | Lists matches (includes `demo`) and live scorecards |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` strictly after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls in order, then streams `{ type: "ball", seq, ... }` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/leaderboard` | Public | Ranked prediction leaderboard |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` (5 msgs/10s limit; HTTP `422` on abuse) |
| `POST /api/matches/:id/ask` | Optional | `{ question }` → `{ answer, grounded, refused, citations }` |
| `POST /api/matches/:id/simulate` | Admin | Trigger ball(s), specific outcomes, or cycle reset |

---

## Running Tests

```bash
npm test
```

Includes:
- `tests/cricket.test.js` — scorecard math, legal-ball overs, prediction buckets & lock rules
- `tests/ai.test.js` — numeric grounding guardrail, Q&A refusals, moderation, innings highlights
- `tests/api.test.js` — full HTTP contract, RBAC, prediction scoring, rate limit, moderation
- `tests/realtime.test.js` — 50 concurrent WebSocket fan-out `< 1s` + reconnect replay gap test

---

## Multi-Instance Scaling with Redis (G1)

Start Redis locally, then launch two instances pointing at the same Redis pub/sub bus (and shared Postgres/DB in production):
```bash
REDIS_URL=redis://127.0.0.1:6379 PORT=3001 INSTANCE_ID=hub-1 npm start
REDIS_URL=redis://127.0.0.1:6379 PORT=3002 INSTANCE_ID=hub-2 SIMULATOR_ENABLED=false npm start
```
