import { Match } from '../models/Match.js';
import { beginMonth } from './loop.js';
import { restoreRoom } from './registry.js';

// Server restart (§7): reload the latest Mongo snapshot of every active
// match into memory and resume at intent collection. Every player starts
// flagged disconnected and re-attaches by userId via room:join; until they
// return, months tick on the cap timer with auto-passes — there is no pause
// feature, auto-pass covers absence.
export async function resumeActiveMatches(io) {
  const docs = await Match.find({ status: 'active' }).lean();
  let resumed = 0;

  for (const doc of docs) {
    if (!doc.stateSnapshot) continue;
    const room = {
      code: doc.roomCode,
      hostUserId: doc.hostUserId,
      status: 'active',
      // The config snapshot taken at match start, not the current config —
      // a match always finishes under the rules it began with (§5.3).
      config: doc.configSnapshot,
      players: doc.players.map((p) => ({
        userId: p.userId,
        username: p.username,
        partyName: p.partyName,
        theta: p.theta,
        locked: true,
        lockOrder: p.partyId,
        partyId: p.partyId,
        connected: false,
      })),
      nextLockOrder: doc.players.length + 1,
      state: doc.stateSnapshot,
      intents: new Map(),
      matchId: doc._id,
      monthTimer: null,
      resolving: false,
    };
    restoreRoom(room);
    beginMonth(io, room);
    resumed += 1;
  }

  if (resumed > 0) {
    console.log(`[resume] resumed ${resumed} active match(es) from snapshots`);
  }
  return resumed;
}
