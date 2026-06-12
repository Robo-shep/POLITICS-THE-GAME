import { fileURLToPath } from 'node:url';

import { isSpreadValid } from './compass.js';
import {
  recomputeSupport,
  pluralityControllerId,
  developmentWeightedTotals,
  sortByPartyId,
  SUPPORT_EPSILON,
} from './support.js';
import { createParty, createMatchState, STATE_ID } from './state.js';

// Build a valid initial match state from locked-in party definitions.
// Initial support = the §5.5 softmax with zero campaign everywhere (pure
// ideological fit). Initial state control = plurality of development-weighted
// initial support (tie -> lower partyId), so all four actions are usable from
// month 1.
export function buildInitialState(partyDefs, config) {
  const parties = partyDefs.map((def) => createParty(def, config));

  // The lobby enforces spread before locking; the seed re-asserts it so a bad
  // caller fails fast instead of producing a degenerate match.
  for (const [i, party] of sortByPartyId(parties).entries()) {
    const others = sortByPartyId(parties).slice(0, i).map((p) => p.theta);
    if (!isSpreadValid(party.theta, others, config.minSpreadDistance)) {
      throw new RangeError(
        `Party ${party.id} (${party.name}) violates minSpreadDistance=${config.minSpreadDistance}`,
      );
    }
  }

  const state = createMatchState(parties, config);
  recomputeSupport(state, config);

  const controllerId = pluralityControllerId(state);
  state.parties.find((p) => p.id === controllerId).controlledStates.push(STATE_ID);

  return state;
}

// ---- M1 checkpoint runner: seed 4 sample parties and verify invariants ----

const SAMPLE_PARTIES = [
  { id: 1, userId: 'u1', name: 'Workers United', theta: { econ: -0.7, auth: 0.3 } },
  { id: 2, userId: 'u2', name: 'National Order', theta: { econ: 0.6, auth: 0.5 } },
  { id: 3, userId: 'u3', name: 'Free Markets Front', theta: { econ: 0.5, auth: -0.6 } },
  { id: 4, userId: 'u4', name: 'Liberty Greens', theta: { econ: -0.5, auth: -0.5 } },
];

async function main() {
  const { default: config } = await import('../../../config/balance.js');
  const state = buildInitialState(SAMPLE_PARTIES, config);

  console.log(JSON.stringify(state, null, 2));
  console.log('\n--- M1 checkpoint assertions ---');

  for (const location of state.locations) {
    const sum = Object.values(location.support).reduce((a, b) => a + b, 0);
    const ok = Math.abs(sum - 1) <= SUPPORT_EPSILON;
    console.log(`${location.id} ${location.name}: support sum = ${sum} ${ok ? 'OK' : 'FAIL'}`);
    if (!ok) process.exitCode = 1;
  }

  console.log('\ndevelopment-weighted totals:', developmentWeightedTotals(state));
  const controller = state.parties.find((p) => p.controlledStates.includes(STATE_ID));
  if (controller) {
    console.log(`state control: ${STATE_ID} -> party ${controller.id} (${controller.name}) OK`);
  } else {
    console.log('state control: UNASSIGNED — FAIL');
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
