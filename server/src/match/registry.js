import { randomBytes } from 'node:crypto';

// One Node process holds all live matches. Lobby code generation is the only
// randomness in the server — none exists in resolution (§6).

const rooms = new Map(); // code -> room

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
const CODE_LENGTH = 6;

function generateCode() {
  let code;
  do {
    code = Array.from(randomBytes(CODE_LENGTH))
      .map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length])
      .join('');
  } while (rooms.has(code));
  return code;
}

export function createRoom(hostUser, config) {
  const room = {
    code: generateCode(),
    hostUserId: hostUser.userId,
    status: 'lobby', // lobby | active | finished
    config,
    players: [], // { userId, username, partyName, theta, locked, lockOrder, partyId, connected }
    nextLockOrder: 1,
    state: null, // live match state once active (match/loop.js mutates it)
    intents: new Map(), // partyId -> intent, last-write-wins until resolution
    matchId: null, // Mongo Match _id, set at start
    monthTimer: null, // monthCapSeconds ceiling timer
    resolving: false, // guards against double resolution (timer + early)
  };
  rooms.set(room.code, room);
  return room;
}

export function getRoom(code) {
  return rooms.get(code) ?? null;
}

// Re-insert a room rebuilt from a Mongo snapshot under its original code
// (server restart resume, §7).
export function restoreRoom(room) {
  rooms.set(room.code, room);
}

export function deleteRoom(code) {
  rooms.delete(code);
}

export function allRooms() {
  return rooms.values();
}

export function findPlayer(room, userId) {
  return room.players.find((p) => p.userId === userId) ?? null;
}

// Public roster for lobby:update broadcasts (no socket internals).
export function lobbyView(room) {
  return {
    code: room.code,
    hostUserId: room.hostUserId,
    status: room.status,
    // For the compass picker's spread circles — display only; the server
    // remains the authority on the rule (§2.1).
    minSpreadDistance: room.config.minSpreadDistance,
    players: room.players.map((p) => ({
      userId: p.userId,
      username: p.username,
      partyName: p.partyName,
      theta: p.theta,
      locked: p.locked,
      lockOrder: p.lockOrder, // lock order becomes partyId — clients key colors off it
      connected: p.connected,
    })),
  };
}
