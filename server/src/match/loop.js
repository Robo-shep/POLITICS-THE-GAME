import { resolveMonth } from '../game/resolve.js';
import { Match } from '../models/Match.js';

// Drives one room's monthly cycle. Resolution trigger (§4, §5.6): a month
// resolves the instant all CONNECTED players have submitted, OR when
// monthCapSeconds expires — whichever first. Disconnected players simply
// have no intent recorded, which resolveMonth treats as a pass, so
// resolution never blocks on absence (§7).

// Persist the match doc (config snapshot at start, §5.3), flip the room to
// active, and arm the first month.
export async function startMatchLoop(io, room) {
  const doc = await Match.create({
    roomCode: room.code,
    hostUserId: room.hostUserId,
    configSnapshot: room.config,
    players: room.players.map((p) => ({
      userId: p.userId,
      username: p.username,
      partyId: p.partyId,
      partyName: p.partyName,
      theta: p.theta,
    })),
    status: 'active',
    currentTerm: room.state.currentTerm,
    currentMonth: room.state.currentMonth,
    // Month-0 snapshot so a restart can resume a just-started match (M5).
    stateSnapshot: room.state,
  });
  room.matchId = doc._id;
  room.status = 'active';
  beginMonth(io, room);
}

export function beginMonth(io, room) {
  room.intents.clear();
  clearMonthTimer(room);
  // unref: the cap timer must never hold the process open after shutdown.
  room.monthTimer = setTimeout(
    () => resolveCurrentMonth(io, room),
    room.config.monthCapSeconds * 1000,
  );
  room.monthTimer.unref();
}

// One intent per party per month, last-write-wins until resolution fires (§7).
export function submitIntent(io, room, partyId, intent) {
  room.intents.set(partyId, intent);
  maybeResolveEarly(io, room);
}

// Early-resolve counts only connected players; also re-checked when a player
// disconnects, so a leaver never delays the remaining submitters.
export function maybeResolveEarly(io, room) {
  if (room.status !== 'active' || room.resolving) return;
  const connected = room.players.filter((p) => p.connected && p.partyId != null);
  if (connected.length === 0) return; // fully abandoned: the cap timer still fires
  if (connected.every((p) => room.intents.has(p.partyId))) {
    resolveCurrentMonth(io, room);
  }
}

export async function resolveCurrentMonth(io, room) {
  if (room.status !== 'active' || room.resolving) return;
  room.resolving = true;
  clearMonthTimer(room);

  try {
    const intents = Object.fromEntries(room.intents);
    const { rejections, winnerId } = resolveMonth(room.state, intents, room.config);
    const resolvedMonth = room.state.currentMonth - 1;

    for (const { partyId, reason } of rejections) {
      const player = room.players.find((p) => p.partyId === partyId);
      if (player) {
        io.to(`user:${player.userId}`).emit('intent:rejected', { month: resolvedMonth, reason });
      }
    }

    if (winnerId != null) room.status = 'finished';

    // §5.6.7 order: snapshot to Mongo, then broadcast. A failed snapshot is
    // logged but does not stall the match — liveness over persistence.
    try {
      await snapshotMatch(room, winnerId);
    } catch (err) {
      console.error(`[loop] snapshot failed for room ${room.code}:`, err);
    }
    io.to(room.code).emit('state:update', room.state);

    if (winnerId != null) {
      // §5.8: match finished — broadcast match:end after the final snapshot;
      // the month cycle stops here.
      io.to(room.code).emit('match:end', { winnerId });
      room.resolving = false;
      return;
    }

    room.resolving = false;
    beginMonth(io, room);
  } catch (err) {
    room.resolving = false;
    console.error(`[loop] resolution failed for room ${room.code}:`, err);
  }
}

export function stopMatchLoop(room) {
  clearMonthTimer(room);
}

async function snapshotMatch(room, winnerId = null) {
  await Match.updateOne(
    { _id: room.matchId },
    {
      $set: {
        stateSnapshot: room.state,
        currentTerm: room.state.currentTerm,
        currentMonth: room.state.currentMonth,
        status: room.status,
        winner: winnerId,
      },
    },
  );
}

function clearMonthTimer(room) {
  if (room.monthTimer) {
    clearTimeout(room.monthTimer);
    room.monthTimer = null;
  }
}
