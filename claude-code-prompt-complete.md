# Claude Code Build Prompt — Political Strategy Game, Complete MVP

> **How to use:** Put this file alone in an empty repo and open Claude Code there. This prompt is fully self-contained — no other documents are needed. Everything below the line is the build instruction.

---

You are building the complete MVP of a multiplayer, browser-based political strategy game. This document is the **single authoritative source** for scope, rules, numbers, and architecture. Where you face an ambiguity not covered here, choose the simplest deterministic option and note it in the README — do not invent mechanics or numbers.

## 1. Design context (for coherent decisions — do NOT implement beyond MVP scope)

Players each run a political party inside one country. The core tension: **money is fast and powers everything outside the legislature; political credit is slow and is the only currency that moves laws and seats.** The full game has three win paths (clean electoral victory, corrupt cash-out, coup), an entity layer of corporations/communities, a catalog of contestable laws, and a hypocrisy-pricing system on a 2D political compass. **The MVP builds only the electoral path** — a complete, winnable game that tests whether the two-currency loop is fun. Name things and structure config knowing the larger game exists (e.g., the laws array holds one law but is an array), but implement nothing beyond §5's scope.

## 2. Architecture invariants — non-negotiable

1. **Server-authoritative.** The server holds the only canonical game state, in memory, and is the only thing that mutates it. Clients send *intents* ("spend 50 money on campaign in L3"), never state. Every intent is validated server-side (legality + affordability) regardless of any client-side checks; client validation is UX, not security.
2. **Deterministic resolution.** Identical `(state, intents, config)` must produce identical output. No `Math.random` anywhere in resolution. All iteration where order matters is explicitly sorted (rules in §6). All tie-breaks are defined (rules in §6).
3. **Every tunable number lives in `config/balance.js`.** No magic numbers in logic. The values in §4 are the starting values — use them exactly; do not adjust them.
4. **MongoDB stores persistence, not live state.** Live match state lives in server memory; write a snapshot to Mongo once per resolved month and at match end — never per action.

## 3. Stack

React (Vite) client · Node + Express + Socket.IO server · MongoDB via Mongoose. Auth: bcrypt + JWT, with the JWT presented on the socket handshake. One Node process holds all live matches in a `Map`. State broadcasts send the **full state object** (a few KB) — no deltas.

## 4. Config — `config/balance.js` (use these exact values)

```js
module.exports = {
  // ---- Timing ----
  monthCapSeconds: 180,        // CEILING: a month resolves the instant all connected players
                               // have submitted, OR when this timer expires — whichever first.
  monthsPerTerm: 24,           // production value; the test config overrides to 6
  termsToWinCentral: 2,        // win = 2 central-election majorities (not necessarily consecutive)

  // ---- Assembly ----
  assemblySeats: 50,           // fixed total; seats redistribute, are never created or destroyed
  creditPerSeat: 3,            // SINK A: credit cost to claim each earned seat at an election

  // ---- Compass / lobby ----
  minSpreadDistance: 0.75,     // no two parties within this euclidean compass distance at lobby

  // ---- Vote share (softmax) ----
  wCampaign: 0.01,             // campaign is CUMULATIVE MONEY; this weight scales it to
                               // compass-distance units (1.0 would saturate the softmax)
  wDistance: 1.5,              // weight on squared euclidean compass distance
  wDevMatch: 0,                // RESERVED — keep 0; the term is undefined until Slice 2
  beta: 2.0,                   // softmax temperature; higher = small leads more decisive

  // ---- Income (per month) ----
  moneyBase: 50,  moneyAxisGain: 30,   // money  = base + gain * max(0, +theta.econ)
  creditBase: 20, creditAxisGain: 15,  // credit = base + gain * max(0, -theta.econ)
  devMoneyMultiplier: 40,              // plus, per controlled location: mult * development

  // ---- Floors (apply LAST in the income phase; nothing pierces them) ----
  creditFloorPerMonth: 8,      // HARD floor on monthly credit income
  moneyStipendPerMonth: 10,    // SOFT floor on monthly money income

  // ---- Converter ----
  propagandaRate: 0.6,         // credit gained per money spent (modified by the law when active)
  hypocrisyLambda: 0,          // RESERVED — Slice 2 pricing multiplier; MUST stay 0 in MVP

  // ---- Law board (exactly one law in the MVP) ----
  lawActivationCost: 10,       // one-time credit cost to activate the law
  upkeepBase: 5,               // credit per month to hold the law active

  // ---- Restoring force ----
  driftRate: 0.05,             // monthly campaign decay: campaign *= (1 - driftRate)

  // ---- Player start ----
  startingMoney: 100,
  startingCredit: 30,

  // ---- Development action ----
  devGainRate: 0.001,          // development gained per money spent on `develop`
  devCap: 1.0,                 // development never exceeds this
};
```

Also create `config/balance.test.js`: identical except `monthsPerTerm: 6` — the playtest config, so elections (and the credit-spending tension) occur often enough to feel.

## 5. Game rules — complete and exact

### 5.1 The compass and the lobby

Every party and location has a position `theta: { econ, auth }`, each component in `[-1, 1]`. At the lobby, each player picks a party name and a theta (two sliders or a click-on-compass picker — functional is fine). The server enforces the **minimum-spread rule**: a player cannot lock in a position within `minSpreadDistance` (euclidean) of any already-locked party; reject with a clear message. The host starts the match once 2–4 players are locked. **Party theta is immutable after lobby** (repositioning is a Slice 2 feature — do not implement).

### 5.2 Seed data (exactly this map)

One state containing five locations:

| id | name | theta (econ, auth) | development |
|---|---|---|---|
| L1 | Industrial Belt | (−0.6, +0.2) | 0.7 |
| L2 | Capital District | (+0.3, +0.4) | 0.9 |
| L3 | Rural Heartland | (+0.4, +0.6) | 0.3 |
| L4 | Coastal Tech Hub | (+0.6, −0.5) | 0.8 |
| L5 | University Town | (−0.5, −0.6) | 0.5 |

**Initial support** per location = the softmax of §5.5 evaluated with zero campaign everywhere (pure ideological fit). **Initial state control** = the party with the plurality of development-weighted initial support across the state's locations (tie → lower partyId). This makes all four actions usable from month 1.

### 5.3 State shapes

```js
// Live match state (server memory; snapshotted to Mongo per month)
{
  locations: [{ id, name, theta: {econ, auth}, development, support: { [partyId]: 0..1 } }],
  parties: [{
    id, userId, name, theta: {econ, auth},
    money, credit,
    controlledStates: [stateId],
    campaign: { [locationId]: number },   // cumulative money invested, decays monthly
    centralMajorities: 0
  }],
  laws: [{ id: 'propaganda_boost', coefficient: 'propagandaRate', delta: 0.4,
           active: false, heldBy: null }],
  assembly: { seats: { [partyId]: int }, total: config.assemblySeats },
  currentTerm, currentMonth, phase
}
```

Mongo collections: `users` (username, passwordHash, stats), `matches` (config snapshot taken at match start for reproducibility, players, status `lobby|active|finished`, currentTerm/Month, embedded `stateSnapshot`, `winner`). Embedded snapshot — the match state is always read/written as one unit.

### 5.4 Currencies and the four actions

**Money** powers everything outside the assembly; **credit** powers only the law and seat-claiming. Each player submits **exactly one intent per month** (or `pass`; disconnected players are auto-passed so resolution never blocks). Validate affordability and legality before applying; reject otherwise (the reject reaches the client as a message, and the player's intent for the month is spent).

1. **`campaign { locationId, spend }`** — allowed in ANY location. `campaign[locationId] += spend`. This is the vote engine.
2. **`propaganda { spend }`** — the pure money→credit converter, nothing else: `credit += spend * effectivePropagandaRate`, where the effective rate = `config.propagandaRate + (law active ? law.delta : 0)`.
3. **`develop { locationId, spend }`** — ONLY in locations of a state the party controls. `development = min(devCap, development + spend * devGainRate)`.
4. **`law_toggle { activate }`** — activate: requires the law inactive; costs `lawActivationCost` credit; sets `active=true, heldBy=party`. Release: only the holder may release; sets `active=false, heldBy=null`, no refund.

### 5.5 Vote share — the softmax (implement exactly)

```
score(p, L) = wCampaign * campaign[p][L]
            − wDistance * ((p.theta.econ − L.theta.econ)² + (p.theta.auth − L.theta.auth)²)
            + wDevMatch * 0            // reserved term, weight is 0

share(p, L) = softmax over parties of (beta * score(p, L))
```

Subtract the max score before exponentiating (numerical stability). Shares per location sum to 1.

### 5.6 The monthly loop — phase order is game rules, do not reorder

On resolution trigger (all submitted OR timer expired), run `resolveMonth(state, intents, config)`:

1. **Income.** Per party: money and credit per the §4 formulas, plus `devMoneyMultiplier * development` for each controlled location. Apply the floors LAST: `credit = max(credit, creditFloorPerMonth)`, `money = max(money, moneyStipendPerMonth)` (floors apply to the monthly income amounts, then add to balances).
2. **Intents**, applied in ascending partyId order (see §6).
3. **Law upkeep.** If the law is active: charge `upkeepBase` to `heldBy`; if they cannot pay, the law lapses (`active=false, heldBy=null`).
4. **Drift = campaign decay.** For every party and location: `campaign *= (1 − driftRate)`. There is no other drift mechanism.
5. **Recompute support** for every location via §5.5 and store it (stored support is a *cache* of the softmax — never a second source of truth). Renormalize to sum exactly 1.
6. **Election**, if `currentMonth > 0 && currentMonth % monthsPerTerm === 0` (see §5.7).
7. **Win check** (§5.8). Increment month. Snapshot to Mongo. Broadcast full state.

Rationale you should preserve in comments: income precedes intents so this month's earnings are spendable; upkeep follows intents so a player can refill credit via propaganda before the bill; floors are last inside income so nothing pierces them.

### 5.7 Elections — earned seats, then SINK A (claiming costs credit)

1. `weightedTotal[p] = Σ over locations of share(p, L) * L.development`.
2. **Earned seats** = largest-remainder (Hamilton) apportionment of `assemblySeats` over `weightedTotal`; remainder ties → lower partyId.
3. **Claiming (sink A):** each party claims `min(earned[p], floor(credit[p] / creditPerSeat))` seats, paying `creditPerSeat` per seat claimed.
4. **Redistribution of unclaimed seats:** while unclaimed seats remain, award one seat at a time to the party with the highest `weightedTotal` among parties that can still pay (tie → lower partyId), charging each seat. If NO party can pay, distribute all remaining seats free by largest remainder over `weightedTotal` (a seat vacuum is filled — the assembly total is invariant; the incentive to pay survives because rivals who CAN pay scoop your unclaimed seats first).
5. `assembly.seats = claimed totals` — assert `Σ == assemblySeats`.
6. **State control reassignment:** plurality of development-weighted support (tie → lower partyId).
7. **Majority count:** any party with `seats > assemblySeats / 2` gets `centralMajorities += 1`.

### 5.8 Win

First party with `centralMajorities >= termsToWinCentral` wins; match status `finished`, broadcast `match:end`, final snapshot. Exactly one winner is possible per election (majorities are exclusive).

## 6. Determinism rules (enforce in code and tests)

Intents are applied in **ascending partyId order**. Conflicting `law_toggle` activations in one month: first in that order succeeds; later ones are rejected. All apportionment and plurality ties break to **lower partyId**. Support is renormalized after recomputation and asserted with an epsilon (1e-9), never exact equality. No unseeded randomness exists anywhere in resolution.

## 7. Sockets, disconnects, resume

Events: `room:create` → code; `room:join` by code; `lobby:lockTheta` (server validates spread); `room:start` (host, 2–4 locked players); `intent:submit` (one per party per month, **last-write-wins** until resolution fires); `state:update` (full state fan-out after each resolution); `match:end`. JWT rides the handshake. Disconnect: flag the player, auto-`pass` them each month; rejoin re-attaches by userId and receives current state. Server restart: reload the latest Mongo snapshot into memory and resume at intent collection. No pause feature in the MVP — auto-pass covers absence.

## 8. Out of scope — do NOT build any of this

No coup/dictator or grifter paths; no sell-out (credit→money) converter; no hypocrisy multiplier (λ stays 0); no party repositioning; no additional laws, amendments, or supermajority; no entity layer (corporations/communities/media — the axis income formula is their stand-in); no backlash or anti-pile-on; no multiple states; no Redis; no visual design effort (the client must be functional and legible: lobby with compass picker, map with 5 locations showing support bars + theta + development, currency display, assembly seat counts, law status + toggle, intent forms, live updates).

## 9. Build in milestones — STOP at each checkpoint, report, and wait for go-ahead

**M1 — Scaffold.** Repo structure (`/server`, `/client`, `/config`), both configs, state shapes, spread-distance util, and a `seed.js` producing a valid initial state (initial support via zero-campaign softmax; initial control by plurality). *Checkpoint: print the seeded state for 4 sample parties; confirm support sums to 1 and control is assigned.*

**M2 — Server plumbing.** Express + Socket.IO, in-memory match registry, auth (bcrypt/JWT, Mongoose users), lobby flow including theta locking with spread validation. *Checkpoint: two socket clients create/join a room, lock spread-valid thetas, and a third locking too close is rejected.*

**M3 — The loop.** Intent collection (cap + early-resolve-on-all-submitted), `resolveMonth` phases 1–5 and 7, broadcast, per-month Mongo snapshot. *Checkpoint: a scripted 3-month run with hardcoded intents resolves deterministically — run it twice, deep-equal the results.*

**M4 — Actions, election, win.** All four actions with validation, the §5.7 election including the full claiming/redistribution algorithm, win check. *Checkpoint: a scripted full match on the test config reaches a 2-majority victory; assert assembly conservation every election.*

**M5 — Persistence + tests.** Resume-from-snapshot; the test suite of §10. *Checkpoint: kill the server mid-match, restart, resume, finish; all tests green.*

**M6 — Client.** Lobby (join + compass picker), match screen per §8's list, live updates. *Checkpoint: two humans complete a full match in two browser tabs on the test config.*

## 10. Tests (the invariants as a suite)

Support sums to 1 ± 1e-9 for every location after every resolved month. No action spends currency the party lacks; monthly income never lands below the floors. `Σ assembly.seats == assemblySeats` after every election, including the free-fill edge case (construct a scenario where no party can pay). Determinism: `resolveMonth` on cloned identical inputs twice → deep-equal. Tie-breaks: two parties with identical `weightedTotal` → lower partyId wins the contested seat. Spread rule: a lobby theta within `minSpreadDistance` of a locked party is rejected. A scripted full match on the test config terminates with exactly one winner.

## 11. Deliverables

`npm run dev` for server and client; README covering setup, env vars (`MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN`), how to run with the test config, and any ambiguity decisions you made. Passing suite. Start with M1 and do not proceed past any checkpoint without explicit go-ahead.
