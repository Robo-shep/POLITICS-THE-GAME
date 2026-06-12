// M2 checkpoint: two socket clients create/join a room and lock spread-valid
// thetas; a third locking too close is rejected. Bonus: the third re-locks a
// valid theta and the host starts the match, proving the full lobby->state
// pipeline. Run: node scripts/m2-checkpoint.js
import { io as ioClient } from 'socket.io-client';

import { disconnectDb } from '../src/db.js';
import { startServer } from '../src/index.js';

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

function emit(socket, event, ...args) {
  return new Promise((resolve) => socket.emit(event, ...args, resolve));
}

function connectSocket(port, token) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://127.0.0.1:${port}`, { auth: { token }, transports: ['websocket'] });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

async function register(port, username, password) {
  const res = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`register ${username}: ${body.error}`);
  return body.token;
}

const { httpServer, io, port } = await startServer({ port: 0 });
console.log(`server up on :${port}\n`);

const run = String(Date.now()).slice(-7); // unique usernames per run
const sockets = [];

try {
  const [tokenA, tokenB, tokenC] = await Promise.all(
    ['alice', 'bob', 'cara'].map((u) => register(port, `${u}_${run}`, 'hunter22')),
  );

  // Handshake auth: a bad token must be refused before any handler runs.
  const badAuth = await connectSocket(port, 'not-a-jwt').then(
    () => false,
    () => true,
  );
  check('bad JWT rejected at handshake', badAuth);

  const [a, b, c] = await Promise.all([tokenA, tokenB, tokenC].map((t) => connectSocket(port, t)));
  sockets.push(a, b, c);

  const created = await emit(a, 'room:create');
  check('A creates room', created.ok, `code=${created.code}`);
  const code = created.code;

  const joinedB = await emit(b, 'room:join', { code });
  check('B joins room', joinedB.ok);
  const badJoin = await emit(c, 'room:join', { code: 'ZZZZZZ' });
  check('C joining bogus code rejected', !badJoin.ok, badJoin.error);
  const joinedC = await emit(c, 'room:join', { code });
  check('C joins room', joinedC.ok);

  const lockA = await emit(a, 'lobby:lockTheta', {
    partyName: 'Workers United',
    theta: { econ: -0.7, auth: 0.3 },
  });
  check('A locks (-0.7, 0.3)', lockA.ok);

  const lockB = await emit(b, 'lobby:lockTheta', {
    partyName: 'National Order',
    theta: { econ: 0.6, auth: 0.5 },
  });
  check('B locks (0.6, 0.5)', lockB.ok);

  // Distance to B is ~0.07 — far inside minSpreadDistance 0.75.
  const lockCBad = await emit(c, 'lobby:lockTheta', {
    partyName: 'Order Plus',
    theta: { econ: 0.55, auth: 0.45 },
  });
  check('C locking too close to B is rejected', !lockCBad.ok, lockCBad.error);

  const lockCGood = await emit(c, 'lobby:lockTheta', {
    partyName: 'Liberty Greens',
    theta: { econ: -0.5, auth: -0.5 },
  });
  check('C re-locks at (-0.5, -0.5)', lockCGood.ok);

  const notHost = await emit(b, 'room:start');
  check('non-host start rejected', !notHost.ok, notHost.error);

  const stateAtB = new Promise((resolve) => b.once('state:update', resolve));
  const started = await emit(a, 'room:start');
  check('host starts match', started.ok);

  const state = await stateAtB;
  check('B receives state:update broadcast', Boolean(state));
  check('3 parties seeded', state.parties.length === 3);
  check(
    'partyIds follow lock order',
    state.parties.every((p, i) => p.id === i + 1) && state.parties[0].name === 'Workers United',
  );
  const sumsOk = state.locations.every(
    (l) => Math.abs(Object.values(l.support).reduce((s, v) => s + v, 0) - 1) <= 1e-9,
  );
  check('support sums to 1 in all locations', sumsOk);
} catch (err) {
  console.error(err);
  failures += 1;
} finally {
  for (const s of sockets) s.disconnect();
  io.close();
  httpServer.close();
  await disconnectDb();
}

console.log(failures === 0 ? '\nM2 checkpoint: ALL OK' : `\nM2 checkpoint: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
