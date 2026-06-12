import { submitIntent } from '../match/loop.js';
import { getRoom, findPlayer } from '../match/registry.js';

const INTENT_TYPES = new Set(['campaign', 'propaganda', 'develop', 'law_toggle', 'pass']);

export function registerMatchHandlers(io, socket) {
  const user = socket.data.user;
  const fail = (ack, error) => typeof ack === 'function' && ack({ ok: false, error });

  socket.on('intent:submit', (intent, ack) => {
    const room = socket.data.roomCode ? getRoom(socket.data.roomCode) : null;
    if (!room) return fail(ack, 'not in a room');
    if (room.status !== 'active') return fail(ack, 'match is not active');

    const player = findPlayer(room, user.userId);
    if (!player || player.partyId == null) return fail(ack, 'not a party in this match');

    // Shape check only — the authoritative legality/affordability validation
    // happens in resolution (§2.1); client checks are UX, not security.
    if (!intent || typeof intent !== 'object' || !INTENT_TYPES.has(intent.type)) {
      return fail(ack, 'intent type must be campaign|propaganda|develop|law_toggle|pass');
    }

    submitIntent(io, room, player.partyId, intent);
    if (typeof ack === 'function') ack({ ok: true });
  });
}
