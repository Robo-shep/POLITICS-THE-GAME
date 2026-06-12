// M4 checkpoint: a scripted full match on the test config reaches a
// 2-majority victory; assembly conservation is asserted at every election.
// Also exercises the two hairiest election branches directly: the free-fill
// case (no party can pay) and the remainder tie-break (lower partyId wins).
// Pure — no server or Mongo needed. Run: node scripts/m4-checkpoint.js
import { deepStrictEqual } from 'node:assert/strict';

import { apportionLargestRemainder, runElection } from '../src/game/election.js';
import { resolveMonth } from '../src/game/resolve.js';
import { buildInitialState } from '../src/game/seed.js';

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

const { default: config } = await import('../../config/balance.test.js');

const PARTIES = [
  { id: 1, userId: 'u1', name: 'Workers United', theta: { econ: -0.7, auth: 0.3 } },
  { id: 2, userId: 'u2', name: 'National Order', theta: { econ: 0.6, auth: 0.5 } },
  { id: 3, userId: 'u3', name: 'Liberty Greens', theta: { econ: -0.5, auth: -0.5 } },
];

// ---- Scripted full match: P1 campaigns the high-development locations every
// month with its full pre-income balance; P2/P3 never submit (auto-pass).
// Credit accrues passively, so P1 can pay sink A at each election.

const TARGETS = ['L2', 'L4', 'L1']; // development 0.9, 0.8, 0.7
const MAX_MONTHS = 80;

function playMatch() {
  const state = buildInitialState(structuredClone(PARTIES), config);
  const log = { elections: [], months: 0, winnerId: null };

  for (let i = 0; i < MAX_MONTHS; i += 1) {
    const p1 = state.parties.find((p) => p.id === 1);
    const isElectionMonth =
      state.currentMonth > 0 && state.currentMonth % config.monthsPerTerm === 0;
    const intents = {
      1: {
        type: 'campaign',
        locationId: TARGETS[state.currentMonth % TARGETS.length],
        spend: Math.max(1, p1.money), // pre-income balance: always affordable
      },
    };

    const { election, winnerId } = resolveMonth(state, intents, config);

    if (isElectionMonth) {
      const seatSum = Object.values(state.assembly.seats).reduce((s, n) => s + n, 0);
      log.elections.push({
        month: state.currentMonth - 1,
        seats: { ...state.assembly.seats },
        seatSum,
        earned: election.earned,
      });
    }
    log.months = state.currentMonth;
    if (winnerId != null) {
      log.winnerId = winnerId;
      log.finalState = structuredClone(state);
      break;
    }
  }
  return log;
}

const run1 = playMatch();
const run2 = playMatch();

check(
  `match terminates with a winner within ${MAX_MONTHS} months`,
  run1.winnerId != null,
  `winner=P${run1.winnerId} after ${run1.months} months, ${run1.elections.length} election(s)`,
);
check('winner is P1 (the only campaigner)', run1.winnerId === 1);

const winner = run1.finalState?.parties.find((p) => p.id === run1.winnerId);
check(
  `winner has exactly termsToWinCentral (${config.termsToWinCentral}) majorities`,
  winner?.centralMajorities === config.termsToWinCentral,
  `got ${winner?.centralMajorities}`,
);
check(
  'exactly one winner (no other party has 2 majorities)',
  run1.finalState?.parties.filter((p) => p.centralMajorities >= config.termsToWinCentral)
    .length === 1,
);
check(
  `assembly conservation at every election (Σ seats == ${config.assemblySeats})`,
  run1.elections.length > 0 && run1.elections.every((e) => e.seatSum === config.assemblySeats),
  run1.elections.map((e) => `m${e.month}:${e.seatSum}`).join(' '),
);
check(
  'elections fire on the monthsPerTerm schedule',
  run1.elections.every((e) => e.month % config.monthsPerTerm === 0),
);
check('currentTerm == number of elections held', run1.finalState?.currentTerm === run1.elections.length);
check('state.phase is finished', run1.finalState?.phase === 'finished');

try {
  deepStrictEqual(run1, run2);
  check('full match replayed: deep-equal (determinism end to end)', true);
} catch {
  check('full match replayed: deep-equal (determinism end to end)', false);
}

console.log('\nelection log:');
for (const e of run1.elections) {
  console.log(`  month ${e.month}: earned=${JSON.stringify(e.earned)} claimed=${JSON.stringify(e.seats)}`);
}

// ---- Free-fill edge case: NO party can pay -> all seats distribute free by
// largest remainder; the assembly total is invariant.

console.log('\n--- election edge cases ---');
{
  const state = buildInitialState(structuredClone(PARTIES), config);
  for (const p of state.parties) p.credit = 0;
  const { claimed } = runElection(state, config);
  const sum = Object.values(claimed).reduce((s, n) => s + n, 0);
  check('free fill: Σ seats == assemblySeats with zero credit everywhere', sum === config.assemblySeats, JSON.stringify(claimed));
  check('free fill: no credit went negative', state.parties.every((p) => p.credit === 0));
}

// Partial-payment path: one party can afford a few seats, rivals scoop what
// they can, the vacuum fills free.
{
  const state = buildInitialState(structuredClone(PARTIES), config);
  state.parties.find((p) => p.id === 1).credit = 7; // 2 seats worth
  state.parties.find((p) => p.id === 2).credit = 0;
  state.parties.find((p) => p.id === 3).credit = 4; // 1 seat worth
  const { claimed } = runElection(state, config);
  const sum = Object.values(claimed).reduce((s, n) => s + n, 0);
  check('partial pay: Σ seats == assemblySeats', sum === config.assemblySeats, JSON.stringify(claimed));
  check(
    'partial pay: leftover credit is below creditPerSeat for every payer',
    state.parties.every((p) => p.credit < config.creditPerSeat),
    JSON.stringify(state.parties.map((p) => p.credit)),
  );
}

// Remainder tie-break: identical weights, odd seat -> lower partyId.
{
  const result = apportionLargestRemainder(3, { 1: 1, 2: 1 }, [1, 2]);
  check('apportionment tie -> lower partyId wins the contested seat', result[1] === 2 && result[2] === 1, JSON.stringify(result));
}

console.log(failures === 0 ? '\nM4 checkpoint: ALL OK' : `\nM4 checkpoint: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
