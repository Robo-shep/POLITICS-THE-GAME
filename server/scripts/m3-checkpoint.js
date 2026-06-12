// M3 checkpoint: a scripted 3-month run with hardcoded intents resolves
// deterministically — run twice on cloned inputs, deep-equal the results.
// Part 2 smoke-tests the live plumbing: intent collection over sockets,
// early-resolve-on-all-submitted, rejection messages, broadcast, and the
// per-month Mongo snapshot. Run: node scripts/m3-checkpoint.js
import { deepStrictEqual } from 'node:assert/strict';

import { io as ioClient } from 'socket.io-client';

import { disconnectDb } from '../src/db.js';
import { resolveMonth } from '../src/game/resolve.js';
import { buildInitialState } from '../src/game/seed.js';
import { STATE_ID } from '../src/game/state.js';
import { startServer } from '../src/index.js';
import { Match } from '../src/models/Match.js';

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

// ---- Part 1: deterministic 3-month scripted run (pure, no server/Mongo) ----

const PARTIES = [
  { id: 1, userId: 'u1', name: 'Workers United', theta: { econ: -0.7, auth: 0.3 } },
  { id: 2, userId: 'u2', name: 'National Order', theta: { econ: 0.6, auth: 0.5 } },
  { id: 3, userId: 'u3', name: 'Liberty Greens', theta: { econ: -0.5, auth: -0.5 } },
];

function scriptedIntents(controllerId) {
  // Month 1: the controller develops; the lowest non-controller attempts an
  // unaffordable campaign (tests the reject-consumes-intent path); the third
  // party submits nothing (tests auto-pass).
  const nonControllers = PARTIES.map((p) => p.id).filter((id) => id !== controllerId);
  return [
    {
      1: { type: 'law_toggle', activate: true },
      2: { type: 'campaign', locationId: 'L3', spend: 60 },
      3: { type: 'propaganda', spend: 40 }, // P1 activated earlier this month -> rate 1.0
    },
    {
      [controllerId]: { type: 'develop', locationId: 'L2', spend: 40 },
      [nonControllers[0]]: { type: 'campaign', locationId: 'L1', spend: 5000 },
    },
    {
      1: { type: 'propaganda', spend: 30 },
      2: { type: 'campaign', locationId: 'L3', spend: 50 },
      3: { type: 'law_toggle', activate: false }, // P1 holds it -> rejected
    },
  ];
}

function runScript(state, months, config) {
  const log = [];
  for (const intents of months) {
    const { rejections } = resolveMonth(state, intents, config);
    log.push({ rejections, state: structuredClone(state) });
  }
  return log;
}

const { default: testConfig } = await import('../../config/balance.test.js');
const initial = buildInitialState(structuredClone(PARTIES), testConfig);
const controllerId = initial.parties.find((p) => p.controlledStates.includes(STATE_ID)).id;
const months = scriptedIntents(controllerId);
console.log(`initial controller of ${STATE_ID}: party ${controllerId}\n`);

const runA = runScript(structuredClone(initial), structuredClone(months), testConfig);
const runB = runScript(structuredClone(initial), structuredClone(months), testConfig);

try {
  deepStrictEqual(runA, runB);
  check('two runs on cloned inputs are deep-equal (states + rejections, all 3 months)', true);
} catch {
  check('two runs on cloned inputs are deep-equal (states + rejections, all 3 months)', false);
}

const [m0, m1, m2] = runA;
check('month counter advances 1,2,3', runA.every((m, i) => m.state.currentMonth === i + 1));
check('month 0: no rejections', m0.rejections.length === 0, JSON.stringify(m0.rejections));
check(
  'month 0: law active, held by P1',
  m0.state.laws[0].active && m0.state.laws[0].heldBy === 1,
);

// P1 credit after month 0: 30 start + (20 + 15*0.7) income - 10 activation - 5 upkeep
const p1 = m0.state.parties.find((p) => p.id === 1);
check('P1 credit = 45.5 (income, activation, upkeep in §5.6 order)', Math.abs(p1.credit - 45.5) <= 1e-9, `got ${p1.credit}`);
// P3 propaganda converted at the boosted rate 1.0 because P1 (lower id)
// activated the law earlier in the same intent phase: 30 + 27.5 + 40*1.0
const p3 = m0.state.parties.find((p) => p.id === 3);
check('P3 credit = 97.5 (propaganda at law-boosted rate 1.0)', Math.abs(p3.credit - 97.5) <= 1e-9, `got ${p3.credit}`);
// P2's 60 campaign in L3 drifted once: 60 * (1 - 0.05)
const p2 = m0.state.parties.find((p) => p.id === 2);
check('P2 campaign[L3] = 57 after one drift', Math.abs(p2.campaign.L3 - 57) <= 1e-9, `got ${p2.campaign.L3}`);

check(
  'month 1: unaffordable campaign rejected, intent consumed',
  m1.rejections.length === 1 && m1.rejections[0].reason === 'not enough money',
  JSON.stringify(m1.rejections),
);
const devBefore = initial.locations.find((l) => l.id === 'L2').development;
const devAfter = m1.state.locations.find((l) => l.id === 'L2').development;
check(
  `month 1: controller P${controllerId} developed L2 (+40*devGainRate)`,
  Math.abs(devAfter - Math.min(testConfig.devCap, devBefore + 40 * testConfig.devGainRate)) <= 1e-9,
  `${devBefore} -> ${devAfter}`,
);

check(
  'month 2: non-holder law release rejected',
  m2.rejections.length === 1 && m2.rejections[0].reason === 'only the holder can release the law',
  JSON.stringify(m2.rejections),
);
check('month 2: law still active, still held by P1', m2.state.laws[0].active && m2.state.laws[0].heldBy === 1);

const balancesOk = runA.every((m) => m.state.parties.every((p) => p.money >= 0 && p.credit >= 0));
check('no balance ever negative', balancesOk);
const sumsOk = runA.every((m) =>
  m.state.locations.every(
    (l) => Math.abs(Object.values(l.support).reduce((s, v) => s + v, 0) - 1) <= 1e-9,
  ),
);
check('support sums to 1 in every location after every month', sumsOk);

// ---- Part 2: live plumbing — sockets, early resolve, rejection message, snapshot ----

console.log('\n--- live plumbing ---');
const { httpServer, io, port } = await startServer({ port: 0 });
console.log(`server up on :${port}\n`);

function emit(socket, event, ...args) {
  return new Promise((resolve) => socket.emit(event, ...args, resolve));
}

function once(socket, event, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://127.0.0.1:${port}`, { auth: { token }, transports: ['websocket'] });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

async function register(username) {
  const res = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'hunter22' }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`register ${username}: ${body.error}`);
  return body.token;
}

const run = String(Date.now()).slice(-7);
const sockets = [];

try {
  const [tokenA, tokenB] = await Promise.all([`ada_${run}`, `bo_${run}`].map(register));
  const [a, b] = await Promise.all([tokenA, tokenB].map(connectSocket));
  sockets.push(a, b);

  const created = await emit(a, 'room:create');
  const code = created.code;
  await emit(b, 'room:join', { code });
  await emit(a, 'lobby:lockTheta', { partyName: 'Workers United', theta: { econ: -0.7, auth: 0.3 } });
  await emit(b, 'lobby:lockTheta', { partyName: 'National Order', theta: { econ: 0.6, auth: 0.5 } });

  const initialState = once(b, 'state:update');
  const started = await emit(a, 'room:start');
  check('host starts match (Match doc persisted)', started.ok, started.error);
  await initialState;

  const early = await emit(a, 'intent:submit', { type: 'sabotage' });
  check('unknown intent type fails the shape check', !early.ok, early.error);

  const subA = await emit(a, 'intent:submit', { type: 'campaign', locationId: 'L1', spend: 50 });
  check('A submits campaign', subA.ok);

  // B's submission completes the set of connected players -> early resolve,
  // no 180s cap wait.
  const month1 = once(b, 'state:update');
  const subB = await emit(b, 'intent:submit', { type: 'propaganda', spend: 40 });
  check('B submits propaganda', subB.ok);
  const s1 = await month1;
  check('early resolve fired: currentMonth = 1', s1.currentMonth === 1, `got ${s1.currentMonth}`);
  const aCampaign = s1.parties.find((p) => p.id === 1).campaign.L1;
  check('A campaign[L1] = 47.5 (50 after one drift)', Math.abs(aCampaign - 47.5) <= 1e-9, `got ${aCampaign}`);

  // Month 2: A's intent is unaffordable -> resolution consumes it and the
  // rejection reaches A as a private message.
  const rejection = once(a, 'intent:rejected');
  const month2 = once(a, 'state:update');
  await emit(a, 'intent:submit', { type: 'campaign', locationId: 'L1', spend: 1e9 });
  await emit(b, 'intent:submit', { type: 'pass' });
  const rej = await rejection;
  check('A receives intent:rejected', rej.reason === 'not enough money', JSON.stringify(rej));
  const s2 = await month2;
  check('month 2 resolved and broadcast', s2.currentMonth === 2, `got ${s2.currentMonth}`);

  const doc = await Match.findOne({ roomCode: code }).lean();
  check('Match doc exists with config snapshot', doc && doc.configSnapshot.assemblySeats === 50);
  check(
    'per-month snapshot persisted (currentMonth = 2)',
    doc && doc.currentMonth === 2 && doc.stateSnapshot.currentMonth === 2,
    doc ? `doc.currentMonth=${doc.currentMonth}` : 'no doc',
  );
  check(
    'snapshot deep-equals the broadcast state',
    doc && JSON.stringify(doc.stateSnapshot) === JSON.stringify(s2),
  );
} catch (err) {
  console.error(err);
  failures += 1;
} finally {
  for (const s of sockets) s.disconnect();
  io.close();
  httpServer.close();
  await disconnectDb();
}

console.log(failures === 0 ? '\nM3 checkpoint: ALL OK' : `\nM3 checkpoint: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
