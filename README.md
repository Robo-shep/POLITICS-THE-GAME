# POLITICS-THE-GAME
yes you read the title i am going to make poltics real, because i think 2025 politics is not real

A multiplayer, browser-based political strategy game — server-authoritative, deterministic resolution, two currencies (fast money, slow political credit). MVP scope: the electoral win path.

## Setup

Requirements: Node 20+, a local MongoDB on `mongodb://127.0.0.1:27017`.

```sh
# server
cd server && npm install
cp .env.example .env        # then set JWT_SECRET
npm run dev                 # http://localhost:3001

# client (second terminal)
cd client && npm install
npm run dev                 # http://localhost:5173
```

Or from the repo root: `npm run dev:server` and `npm run dev:client`.

### Env vars (`server/.env`)

| var | default | purpose |
|---|---|---|
| `PORT` | `3001` | HTTP + Socket.IO port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/politics` | persistence (snapshots, users, matches) |
| `JWT_SECRET` | insecure dev fallback (warns) | auth token signing |
| `CLIENT_ORIGIN` | `http://localhost:5173` | CORS origin for the client |
| `GAME_CONFIG` | production | set `GAME_CONFIG=test` to use `config/balance.test.js` (elections every 6 months instead of 24 — use this for playtests) |

The client reads `VITE_SERVER_URL` (default `http://localhost:3001`).

### Playtest (two humans, two tabs)

1. `GAME_CONFIG=test npm run dev` in `server/`, `npm run dev` in `client/`.
2. Open `http://localhost:5173` in two browser tabs (or browsers); register two accounts.
3. Tab 1: create a room; tab 2: join by the 6-letter code.
4. Each player picks a party name and a compass position (click the compass or use the sliders — positions inside a shaded circle are too close to a locked party and will be rejected), then locks in.
5. The host starts the match. Each month, submit one intent; the month resolves the moment everyone has submitted (or after 180 s). Elections resolve at months 6, 12, 18… — first to 2 assembly majorities wins.

A page refresh (or server restart) re-attaches you to the match automatically via the stored room code.

## Tests and checkpoints

- `npm test` in `server/` — the §10 invariant suite (node:test, no extra deps): support sums, affordability (rejected intents mutate nothing), income floors, assembly conservation incl. free fill, determinism, tie-breaks, spread rule, full-match termination.
- `npm run seed` — M1: seeds 4 sample parties, prints the state, asserts support sums and control assignment.
- `npm run checkpoint:m2` — lobby flow over real sockets incl. spread rejection.
- `npm run checkpoint:m3` — deterministic 3-month scripted run (run twice, deep-equal) plus live intent collection, early resolve, rejection messages, per-month snapshots.
- `npm run checkpoint:m4` — scripted full match to a 2-majority victory; assembly conservation at every election; free-fill, partial-payment, and tie-break branches.
- `npm run checkpoint:m5` — SIGKILLs a real server process mid-match, restarts, asserts the resumed state deep-equals the last pre-kill broadcast, plays to a win, verifies the finished Mongo doc.

## Ambiguity decisions (per spec §1: simplest deterministic option, noted here)

- **ESM throughout**, including `config/balance.js` (`export default` instead of the spec's `module.exports`). Values are exact per spec §4; only the module syntax differs, for consistency with the rest of the codebase.
- **`partyId` is an integer** assigned in lobby lock order (1, 2, 3, …). All determinism rules (intent application order, tie-breaks) key off ascending numeric id.
- **The single MVP state is `S1`** and contains all five locations; `controlledStates` references it by id. The spec implies one state but never names it.
- **`assembly.seats` starts at 0 for every party**; the first election populates it. The spec doesn't define pre-election seat allocation.
- **"Per controlled location" income (§5.6.1)** is read as: every location belonging to a state the party controls. Single-state MVP: controlling S1 earns `devMoneyMultiplier * development` for all five locations.
- **A failed Mongo snapshot logs an error but does not stall the match** — the live in-memory state is canonical (§2.4); persistence is best-effort per month.
- **A month-0 snapshot is written at match start** (in addition to the spec's per-resolved-month writes) so a server restart can resume a just-started match.
- **`currentTerm` increments once per election.**
- **Election timing is spec-literal (§5.6.6):** the condition `currentMonth > 0 && currentMonth % monthsPerTerm === 0` is checked *before* the month increment, so with months starting at 0 the first election resolves during month index `monthsPerTerm` (the term's 25th resolution on the production config); subsequent elections are exactly `monthsPerTerm` apart.
- **Resume behavior:** on startup the server reloads every `status: active` match from its latest snapshot and re-arms the month timer; all players start flagged disconnected (auto-passed) until they `room:join` by code again. A resumed match runs under its **config snapshot from match start**, not the current config. Consequence: abandoned matches (e.g. from checkpoint scripts) keep ticking on the cap timer until someone wins by auto-pass elections — there is no pause or expiry in the MVP. Clear them in dev with `db.matches.updateMany({status:'active'},{$set:{status:'finished'}})`.
- **Client extras beyond the state broadcast:** the server emits a `match:config` event (on start and rejoin) so the client can display costs and election timing without hardcoding config, and `lobby:update` carries `minSpreadDistance` for the compass picker's exclusion circles. `state:update` remains exactly the §5.3 state shape. All client-side checks are display hints; the server stays the sole authority (§2.1).
