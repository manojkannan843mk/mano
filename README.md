# Krikbuzz Live – AI Cricket Match Centre

Built for the **India AI Open Hackathon (Round 2)**, **Krikbuzz Live** is a full-stack, real-time cricket match centre combining live ball-by-ball scoring, sub-second Socket.IO broadcasting with reconnect replay, points-only fan predictions, an auto-updating leaderboard, rate-limited & moderated fan chat, Firebase Authentication & Cloud Firestore persistence with hardened security rules, and server-side Gemini AI analyst features.

> **Points-only gameplay:** All predictions use free virtual points (`1,000` starting points). There is zero real money, deposits, or betting.

---

## Architecture Overview

```text
┌──────────────────────────────────────────────────────────────────────┐
│                   React 19 + Vite + Tailwind CSS v4                  │
│  Dashboard · Match Centre · Predictions · Leaderboard · AI Studio    │
│  AuthView (Firebase Auth) · AdminConsole (Verified Admin Only)       │
└───────────────┬───────────────────────┬──────────────────────────────┘
                │ HTTP + Socket.IO      │ Firebase Client SDK
                ▼                       ▼
┌───────────────────────────────┐  ┌───────────────────────────────────┐
│   Express Server (server.ts)  │  │  Firebase Auth + Cloud Firestore  │
│  • DemoScoringEngine (3s sim) │  │  • Email/Password + Google OAuth  │
│  • SocketHub (match:demo &    │  │  • /admins, /users (PII isolated) │
│    separate chat:demo rooms)  │  │  • /matches, /balls, /messages    │
│  • LiveMatchStore (0-5/6-10/  │  │  • /predictions (batch atomic)    │
│    11+ picks, auto-settle,    │  │  • /leaderboard (public non-PII)  │
│    rate limits, chat history) │  │  • Hardened firestore.rules       │
│  • Moderation (rules + AI)    │  └───────────────────────────────────┘
│  • Gemini Interactions API    │
│    (GEMINI_API_KEY server-    │
│     side only, zero leakage)  │
└───────────────────────────────┘
```

### Key Design Highlights
- **Monotonic Ball Sequencing & Replay (`src/utils/scoringEngine.ts`, `src/utils/seqDedup.ts`)**: Every delivery gets a strictly increasing `seq` number. Wide and no-ball deliveries add extra runs without advancing legal ball counts or overs. Reconnecting clients report `lastSeenSeq` and receive missed deliveries strictly in ascending order with duplicate sequence suppression.
- **Separate Socket.IO Rooms (`server/socketHub.ts`)**: Viewer presence is tracked on `match:demo` while `FanChatPanel` connects on `chat:demo`, preventing duplicate viewer inflation.
- **Two-Layer Fan Chat Moderation (`server/moderation.ts`)**: Deterministic rules filter profanity, Hindi/English slurs, external URLs, excessive character repeats, ALL-CAPS shouting, and betting/telegram scams in 0 ms, followed by Gemini AI moderation (`gemini-helium`, 4.5 s timeout) that gracefully falls back to local rules when quota is exhausted. Every response honestly reports `moderation.source: "ai" | "rules"`.
- **Grounded AI Context (`src/utils/aiContext.ts`, `server/gemini.ts`)**: AI Commentary, Ask the Match, and AI Innings Summary strictly inject a verified match fact sheet (exact top scorer, CRR, RRR, runs required, bowling figures) and cap innings highlights to 3 items. `GEMINI_API_KEY` is never exposed to the client.
- **Defense-in-Depth Security (`firestore.rules`, `security_spec.md`)**:
  - Role isolation: only `/admins/{uid}` or the verified owner email (`spogebob2004@gmail.com` with `email_verified == true`) satisfies `isAdmin()`.
  - PII isolation: `/users/{uid}` is readable strictly by owner or admin; public standings live in `/leaderboard/{uid}` without email fields.
  - Atomic prediction stakes: Firestore enforces `getAfter()` batch deduction so fans cannot create free predictions or inflate points.
  - Server chat deletion ignores client-supplied `isAdmin` flags; only verified server admin tokens can delete another user's message.

---

## India AI Open Round 2 Requirement Matrix

| Requirement | Implementation | Verification Status |
|---|---|---|
| Modern responsive cricket UI & navigation | Dashboard, Match Centre, Predictions, Leaderboard, AI Studio, Auth, Admin | Verified in headless Chromium (`1440×900`, 0 console errors/warnings) |
| Firebase Auth (signup, login, roles) + Cloud Firestore | `AuthView.tsx`, `firestoreService.ts`, `firestore.rules`, server `/api/auth/*` | Rules tests (4/4) & Auth API tests (7/7) PASS |
| Secure fan vs admin roles | `firestore.rules` + `AdminConsoleView` gated to `role === 'admin' && emailVerified` | Verified (`Admin Access Required` when signed out; Dirty Dozen rules tests PASS) |
| Live `demo` match (3 s simulator, monotonic `seq`, math, replay) | `server/demoSimulator.ts`, `DemoReplayBar.tsx`, `/api/matches/demo/*` | Unit tests (4/4) & live API math/replay tests (5/5) PASS |
| Real-time Socket.IO multi-fan broadcast & reconnect replay | `server/socketHub.ts`, `src/App.tsx` dedup set | 3-client live test PASS (`maxLatencyMs = 5 ms`, replay `[3,4,5]` in order) |
| Next-over predictions (`0-5`, `6-10`, `11+`), lock on start, 1/user/over, auto points | `src/utils/predictions.ts`, `server/liveStore.ts`, `PredictionsView.tsx` | Unit tests (4/4) & live API tests (`201`, dup `409`, locked `409`, auto-settle `won` + `240` pts) PASS |
| Auto-updating Leaderboard | `LeaderboardView.tsx`, `leaderboard:updated` Socket.IO broadcast | Sorted descending test PASS & live UI verified |
| Real-time Fan Chat + rate limit + AI moderation | `FanChatPanel.tsx`, `server/moderation.ts`, `/api/live/chat/*` | Clean `201`, cooldown `429`, profanity `422`, betting scam `422` PASS (`source: "rules"` during upstream Gemini quota `429`) |
| Admin demo match & simulator controls | `AdminConsoleView.tsx` (`Pause/Resume`, `Bowl Next Ball`, `Complete Over`, `Reset`, `1s–5s`) | Implemented & build/lint verified (note: local `/api/simulator/*` endpoints remain accessible for live hackathon demos; Firestore mutations strictly require `isAdmin()`) |
| Gemini AI: Commentary, Ask the Match, Innings Summary (3 highlights) | `server/gemini.ts`, `AiStudioView.tsx`, auto-summary on innings end | Endpoints return clean HTTP `429` error message when Gemini API quota is exhausted; **live 200 OK AI generation requires available `GEMINI_API_KEY` quota** |

---

## Setup Instructions

### Prerequisites
- Node.js 20+ (with `npm`)
- A Firebase project with Authentication (Email/Password and/or Google) and Cloud Firestore enabled (config stored in `firebase-applet-config.json`)
- A Gemini API key (`GEMINI_API_KEY`) configured via environment / Secrets panel

### 1. Environment Variables
Copy `.env.example` to `.env` (never commit real secrets):

```env
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"
```

### 2. Install & Run
```bash
npm install
npm run dev
```

The unified Express + Socket.IO + Vite server starts at `http://localhost:3000`.

### 3. Production Build & Lint
```bash
npm run lint     # tsc --noEmit
npm run build    # Vite production build to dist/
NODE_ENV=production npm start
```

### 4. Run Automated Tests
```bash
npx --yes tsx --test \
  src/utils/cricket.test.ts \
  src/utils/scoringEngine.test.ts \
  src/utils/seqDedup.test.ts \
  src/utils/aiContext.test.ts \
  src/utils/predictions.test.ts \
  firestore.rules.test.ts
```

---

## API & Socket.IO Reference

### Auth (Server Session Demo Endpoints)
- `POST /api/auth/signup` – Register a fan account (`201`, duplicate `409`)
- `POST /api/auth/login` – Authenticate user (`200`, invalid `401`)
- `POST /api/auth/logout` – Revoke Bearer session token (`200`)
- `GET /api/auth/me` – Verify active Bearer token (`200` / `401`)

### Matches, Scoring & Replay
- `GET /api/matches` – All matches (`demo` + sample fixtures)
- `GET /api/matches/demo` – Live `demo` match snapshot, `latestSeq`, simulator status
- `GET /api/matches/:id/balls?afterSeq=N&limit=100` – Ascending missed-ball catch-up
- `GET /api/matches/:id/replay?fromSeq=1&toSeq=N` – Full replay frames with CRR/RRR snapshots
- `POST /api/matches/demo/balls` – Record a delivery directly (`dot`, `run`, `four`, `six`, `wicket`, `wide`, `noball`)
- `GET /api/matches/demo/stream` – Optional SSE real-time stream supporting `Last-Event-ID`
- `GET /api/socket/status` – Socket.IO connection stats & viewer count

### Demo Simulator Controls
- `GET /api/simulator/status`
- `POST /api/simulator/start` (`{ intervalMs: 1000..10000 }`)
- `POST /api/simulator/pause`
- `POST /api/simulator/step`
- `POST /api/simulator/complete-over` (bowls legal balls until over finishes & settles predictions)
- `POST /api/simulator/reset` (`{ warmupBalls, autoStart }`; refunds pending demo stakes)

### Real-Time Predictions, Leaderboard & Fan Chat
- `GET /api/live/predictions?matchId=demo&userId=...`
- `POST /api/live/predictions` – Lock `bucket_0_5`, `bucket_6_10`, or `bucket_11_plus` for the next unstarted over (`201`, duplicate/started over `409`)
- `GET /api/live/leaderboard` & `GET /api/leaderboard`
- `GET /api/live/chat/:matchId`
- `POST /api/live/chat/:matchId` – Send message (rate limit `429`, moderation `422`)
- `POST /api/live/chat/:matchId/:messageId/like`
- `DELETE /api/live/chat/:matchId/:messageId` – Author or verified admin only (`req.body.isAdmin` ignored)

### AI Endpoints (Server-Side Gemini API)
- `POST /api/ai/commentary` (`{ matchId, ballId?, seq? }`)
- `POST /api/ai/ask` (`{ matchId, question, history }`)
- `GET /api/ai/summary/:matchId` (cached completed innings summary)
- `POST /api/ai/summary` (`{ matchId, inningsIndex? }`)

### Socket.IO Events
- Client emits: `match:join` (`{ matchId, lastSeenSeq }`), `match:request_replay`, `match:leave`, `chat:join`, `chat:leave`
- Server emits: `match:snapshot`, `match:ball`, `match:replay`, `match:presence`, `match:status`, `match:reset`, `match:innings_ended`, `match:ai_summary`, `prediction:created`, `prediction:settled`, `leaderboard:updated`, `chat:message`, `chat:liked`, `chat:deleted`

---

## Live Hackathon Demo Walkthrough (3 Minutes)

1. **Dashboard (`/`):** Point out the live `India vs Australia (Match ID: demo)` fixture auto-scoring every 3 seconds with monotonic `Seq #`, CRR/RRR, win estimate, and live viewer count.
2. **Match Centre & Replay:** Open **Match Centre**, show the Commentary feed, Scorecard, and Runs-per-Over chart updating live. Click **Pause**, advance a ball, or click **Replay Sequence** to step frame-by-frame through exact historical scoreboards and CRR/RRR.
3. **Fan Chat Moderation:** Switch to the **Fan Chat** tab (badge shows `Real-time · AI-moderated`). Sign in, send a normal cricket comment (broadcasts instantly), try rapid double-sending to show the `429` cooldown, and try a profanity/betting link to demonstrate instant `422` blocking.
4. **Over-Bucket Predictions & Auto-Leaderboard:** Open **Predictions**, pick `0-5 Runs`, `6-10 Runs`, or `11+ Runs` for the next unstarted over (notice the current over is locked with 6-ball progress pips). Try submitting a second pick for the same over to show the 1-pick guard. Switch to **Leaderboard** to watch standings update live when the over finishes and points settle automatically.
5. **AI Match Studio:** Open **AI Studio** to trigger **AI Ball Commentary**, ask `"Who is the top scorer?"` or `"What is the current run rate?"` in **Ask the Match**, and view the 3-highlight **AI Innings Summary** (ensure `GEMINI_API_KEY` has active quota before the live run).
6. **Admin Console (`?section=admin`):** Show role gating when signed out (`Admin Access Required`), then sign in with the verified admin account to manage the `demo` simulator (`Pause/Resume`, `Bowl Next Ball`, `Complete Over`, `Reset`, speed `1s–5s`), publish matches to Cloud Firestore, and manage user roles.

---

## Known Limitations & Honest Notes
- **In-memory `demo` state:** Live `demo` match history, demo over-predictions, and live demo chat reside in memory on the server and reset on server restart (Firestore matches, balls, chat, predictions, and standings persist in Cloud Firestore).
- **Gemini API quota:** During our latest audit run, live calls to `gemini-helium` returned HTTP `429 RESOURCE_EXHAUSTED` from the upstream API quota. All three AI endpoints handle this cleanly with explicit user-facing messages and no fabricated fallback answers, while chat moderation falls back to deterministic local rules (`moderation.source: "rules"`).
