// M5 checkpoint: kill the server mid-match (real SIGKILL on a child
// process), restart it, watch the match resume from the Mongo snapshot, and
// play it to completion. Run: node scripts/m5-checkpoint.js
// (The other half of the M5 gate is `npm test`.)
import { deepStrictEqual } from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { io as ioClient } from 'socket.io-client';

import { connectDb, disconnectDb } from '../src/db.js';
import { Match } from '../src/models/Match.js';

const SERVER_DIR = fileURLToPath(new URL('..', import.meta.url));
const ENV = {
  ...process.env,
  PORT: '0',
  GAME_CONFIG: 'test', // 6-month terms so the match finishes quickly
  JWT_SECRET: 'm5-checkpoint', // both server processes must verify the same tokens
};
const KILL_AT_MONTH = 3;
const TARGETS = ['L2', 'L4', 'L1'];

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

function startServerProcess() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['src/index.js'], {
      cwd: SERVER_DIR,
      env: ENV,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      process.stdout.write(chunk);
      const m = out.match(/listening on :(\d+)/);
      if (m) resolve({ child, port: Number(m[1]), output: () => out });
    });
    child.on('exit', (code) => reject(new Error(`server exited before listening (${code})`)));
  });
}

function connectSocket(port, token) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://127.0.0.1:${port}`, { auth: { token }, transports: ['websocket'] });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

function emit(socket, event, ...args) {
  return new Promise((resolve) => socket.emit(event, ...args, resolve));
}

async function register(port, username) {
  const res = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'hunter22' }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`register ${username}: ${body.error}`);
  return body.token;
}

// On every state:update, submit the next intent — P1 campaigns its full
// pre-income balance, P2 passes — until stopMonth. Returns an unsubscribe.
function autoplay(socket, partyId, stopMonth = Infinity) {
  const handler = (state) => {
    if (state.phase === 'finished' || state.currentMonth >= stopMonth) return;
    const intent =
      partyId === 1
        ? {
            type: 'campaign',
            locationId: TARGETS[state.currentMonth % TARGETS.length],
            spend: Math.max(1, state.parties.find((p) => p.id === 1).money),
          }
        : { type: 'pass' };
    socket.emit('intent:submit', intent, () => {});
  };
  socket.on('state:update', handler);
  return () => socket.off('state:update', handler);
}

function waitForMonth(socket, month, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out waiting for month ${month}`)), timeoutMs);
    const handler = (state) => {
      if (state.currentMonth >= month) {
        clearTimeout(t);
        socket.off('state:update', handler);
        resolve(state);
      }
    };
    socket.on('state:update', handler);
  });
}

function waitForEnd(socket, timeoutMs = 60_000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timed out waiting for match:end')), timeoutMs);
    socket.once('match:end', (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

const run = String(Date.now()).slice(-7);
let serverA = null;
let serverB = null;
const sockets = [];

try {
  // ---- Phase 1: play to month 3, then SIGKILL ----
  serverA = await startServerProcess();

  const [tokenA, tokenB] = await Promise.all(
    [`ada_${run}`, `bo_${run}`].map((u) => register(serverA.port, u)),
  );
  let [a, b] = await Promise.all([tokenA, tokenB].map((t) => connectSocket(serverA.port, t)));
  sockets.push(a, b);

  const { code } = await emit(a, 'room:create');
  await emit(b, 'room:join', { code });
  await emit(a, 'lobby:lockTheta', { partyName: 'Workers United', theta: { econ: -0.7, auth: 0.3 } });
  await emit(b, 'lobby:lockTheta', { partyName: 'National Order', theta: { econ: 0.6, auth: 0.5 } });

  const stopA = autoplay(a, 1, KILL_AT_MONTH);
  const stopB = autoplay(b, 2, KILL_AT_MONTH);
  const atKillMonth = waitForMonth(a, KILL_AT_MONTH);
  const started = await emit(a, 'room:start');
  check('match started', started.ok, started.error);

  const preKillState = await atKillMonth;
  stopA();
  stopB();
  check(`played to month ${KILL_AT_MONTH}`, preKillState.currentMonth === KILL_AT_MONTH);

  serverA.child.kill('SIGKILL');
  a.disconnect();
  b.disconnect();
  console.log(`\nSIGKILL at month ${preKillState.currentMonth} — restarting...\n`);

  // ---- Phase 2: restart, rejoin, resume, finish ----
  serverB = await startServerProcess();
  check('restarted server logged a resume', /resumed \d+ active match/.test(serverB.output()));

  [a, b] = await Promise.all([tokenA, tokenB].map((t) => connectSocket(serverB.port, t)));
  sockets.push(a, b);

  const resumedState = waitForMonth(a, 0); // rejoin emits the current state
  const rejoinA = await emit(a, 'room:join', { code });
  check('A rejoins by code after restart', rejoinA.ok && rejoinA.rejoined === true);
  const resumed = await resumedState;
  check(
    `resume picks up at the killed month (${KILL_AT_MONTH})`,
    resumed.currentMonth === KILL_AT_MONTH,
    `got ${resumed.currentMonth}`,
  );
  try {
    deepStrictEqual(resumed, preKillState);
    check('resumed state deep-equals the last pre-kill broadcast', true);
  } catch {
    check('resumed state deep-equals the last pre-kill broadcast', false);
  }

  const rejoinB = await emit(b, 'room:join', { code });
  check('B rejoins by code after restart', rejoinB.ok && rejoinB.rejoined === true);

  autoplay(a, 1);
  autoplay(b, 2);
  const ended = waitForEnd(a);
  // autoplay only fires on state:update broadcasts, and the rejoin broadcast
  // already happened — so submit the resumed month's intents once explicitly;
  // every later month flows through autoplay.
  a.emit('intent:submit', {
    type: 'campaign',
    locationId: TARGETS[resumed.currentMonth % TARGETS.length],
    spend: Math.max(1, resumed.parties.find((p) => p.id === 1).money),
  }, () => {});
  b.emit('intent:submit', { type: 'pass' }, () => {});

  const { winnerId } = await ended;
  check('match resumed and finished with a winner', winnerId != null, `winner=P${winnerId}`);
  check('winner is P1 (the only campaigner)', winnerId === 1);

  // ---- Verify the final persisted record ----
  await connectDb(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/politics');
  const doc = await Match.findOne({ roomCode: code }).lean();
  check('Mongo doc: status finished', doc?.status === 'finished');
  check('Mongo doc: winner persisted', doc?.winner === winnerId);
  check(
    'Mongo doc: final snapshot is the finished state',
    doc?.stateSnapshot?.phase === 'finished',
  );
} catch (err) {
  console.error(err);
  failures += 1;
} finally {
  for (const s of sockets) s.disconnect();
  serverA?.child.kill('SIGKILL');
  serverB?.child.kill('SIGKILL');
  await disconnectDb();
}

console.log(failures === 0 ? '\nM5 checkpoint: ALL OK' : `\nM5 checkpoint: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
