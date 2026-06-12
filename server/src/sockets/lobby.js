import { isSpreadValid } from '../game/compass.js';
import { buildInitialState } from '../game/seed.js';
import { startMatchLoop, maybeResolveEarly } from '../match/loop.js';
import {
  createRoom,
  getRoom,
  findPlayer,
  lobbyView,
} from '../match/registry.js';

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;

// Every handler acks { ok: true, ... } or { ok: false, error } — rejections
// are messages to the client, never thrown.
export function registerLobbyHandlers(io, socket, config) {
  const user = socket.data.user;

  const fail = (ack, error) => typeof ack === 'function' && ack({ ok: false, error });
  const broadcastLobby = (room) => io.to(room.code).emit('lobby:update', lobbyView(room));

  socket.on('room:create', (ack) => {
    const room = createRoom(user, config);
    room.players.push(newPlayer(user));
    socket.join(room.code);
    socket.data.roomCode = room.code;
    if (typeof ack === 'function') ack({ ok: true, code: room.code });
    broadcastLobby(room);
  });

  socket.on('room:join', ({ code } = {}, ack) => {
    const room = getRoom(String(code ?? '').toUpperCase());
    if (!room) return fail(ack, 'room not found');

    const existing = findPlayer(room, user.userId);
    if (existing) {
      // Rejoin: re-attach by userId (§7) regardless of room status.
      existing.connected = true;
      socket.join(room.code);
      socket.data.roomCode = room.code;
      if (typeof ack === 'function') ack({ ok: true, code: room.code, rejoined: true });
      if (room.status !== 'lobby') {
        // Config rides a separate event so state:update stays exactly the
        // §5.3 state shape; the client uses it for cost/timing display.
        socket.emit('match:config', room.config);
        socket.emit('state:update', room.state);
      }
      broadcastLobby(room);
      return;
    }

    if (room.status !== 'lobby') return fail(ack, 'match already started');
    if (room.players.length >= MAX_PLAYERS) return fail(ack, 'room is full');

    room.players.push(newPlayer(user));
    socket.join(room.code);
    socket.data.roomCode = room.code;
    if (typeof ack === 'function') ack({ ok: true, code: room.code });
    broadcastLobby(room);
  });

  socket.on('lobby:lockTheta', ({ partyName, theta } = {}, ack) => {
    const room = currentRoom(socket);
    if (!room) return fail(ack, 'not in a room');
    if (room.status !== 'lobby') return fail(ack, 'match already started');

    const player = findPlayer(room, user.userId);
    if (!player) return fail(ack, 'not in this room');
    if (player.locked) return fail(ack, 'theta already locked');

    if (typeof partyName !== 'string' || partyName.trim().length < 1) {
      return fail(ack, 'party name required');
    }
    if (!isValidTheta(theta)) {
      return fail(ack, 'theta must be { econ, auth } with each component in [-1, 1]');
    }

    const lockedThetas = room.players.filter((p) => p.locked).map((p) => p.theta);
    if (!isSpreadValid(theta, lockedThetas, room.config.minSpreadDistance)) {
      return fail(
        ack,
        `position is within ${room.config.minSpreadDistance} of an already-locked party — pick a more distinct platform`,
      );
    }

    player.partyName = partyName.trim();
    player.theta = { econ: theta.econ, auth: theta.auth };
    player.locked = true;
    player.lockOrder = room.nextLockOrder++;
    if (typeof ack === 'function') ack({ ok: true });
    broadcastLobby(room);
  });

  socket.on('room:start', async (ack) => {
    const room = currentRoom(socket);
    if (!room) return fail(ack, 'not in a room');
    if (room.status !== 'lobby') return fail(ack, 'match already started');
    if (room.hostUserId !== user.userId) return fail(ack, 'only the host can start');

    const locked = room.players.filter((p) => p.locked);
    if (locked.length !== room.players.length) {
      return fail(ack, 'all players must lock a position first');
    }
    if (locked.length < MIN_PLAYERS || locked.length > MAX_PLAYERS) {
      return fail(ack, `need ${MIN_PLAYERS}-${MAX_PLAYERS} locked players`);
    }

    // partyIds are integers in lock order — the basis of every determinism rule.
    const partyDefs = [...locked]
      .sort((a, b) => a.lockOrder - b.lockOrder)
      .map((p, i) => {
        p.partyId = i + 1;
        return { id: p.partyId, userId: p.userId, name: p.partyName, theta: p.theta };
      });

    room.state = buildInitialState(partyDefs, room.config);
    try {
      // Persists the match doc (config snapshot at start), sets status
      // active, and arms the first month's cap timer.
      await startMatchLoop(io, room);
    } catch (err) {
      console.error('[lobby] failed to start match:', err);
      room.state = null;
      return fail(ack, 'failed to start match — try again');
    }
    if (typeof ack === 'function') ack({ ok: true });
    io.to(room.code).emit('match:config', room.config);
    io.to(room.code).emit('state:update', room.state);
  });

  socket.on('disconnect', () => {
    const room = currentRoom(socket);
    if (!room) return;
    const player = findPlayer(room, user.userId);
    if (!player) return;
    // Flag only — auto-pass during resolution covers absence; rejoin
    // re-attaches by userId. A leaver must not delay the players who have
    // already submitted, so re-check the early-resolve condition.
    player.connected = false;
    if (room.status === 'active') maybeResolveEarly(io, room);
    broadcastLobby(room);
  });
}

function newPlayer(user) {
  return {
    userId: user.userId,
    username: user.username,
    partyName: null,
    theta: null,
    locked: false,
    lockOrder: null,
    partyId: null,
    connected: true,
  };
}

function currentRoom(socket) {
  return socket.data.roomCode ? getRoom(socket.data.roomCode) : null;
}

function isValidTheta(theta) {
  return (
    theta &&
    typeof theta.econ === 'number' &&
    typeof theta.auth === 'number' &&
    Number.isFinite(theta.econ) &&
    Number.isFinite(theta.auth) &&
    Math.abs(theta.econ) <= 1 &&
    Math.abs(theta.auth) <= 1
  );
}
