import { STATE_ID } from './state.js';
import {
  developmentWeightedTotals,
  pluralityControllerId,
  sortByPartyId,
} from './support.js';

// Elections (§5.7): earned seats, then SINK A — claiming costs credit.

// Largest-remainder (Hamilton) apportionment of `seats` over `weights`;
// remainder ties -> lower partyId (§6). partyIds must be ascending.
export function apportionLargestRemainder(seats, weights, partyIds) {
  const totalWeight = partyIds.reduce((sum, id) => sum + weights[id], 0);
  const result = {};
  const remainders = [];
  let assigned = 0;

  for (const id of partyIds) {
    const quota = totalWeight > 0 ? (seats * weights[id]) / totalWeight : 0;
    const base = Math.floor(quota);
    result[id] = base;
    assigned += base;
    remainders.push({ id, remainder: quota - base });
  }

  remainders.sort((a, b) => b.remainder - a.remainder || a.id - b.id);
  for (let i = 0; assigned < seats; i += 1) {
    result[remainders[i % remainders.length].id] += 1;
    assigned += 1;
  }
  return result;
}

// Mutates seats, credit, state control, and majority counts. The assembly
// total is invariant: seats redistribute, are never created or destroyed.
export function runElection(state, config) {
  const parties = sortByPartyId(state.parties);
  const ids = parties.map((p) => p.id);

  // 1. weightedTotal[p] = Σ over locations of share(p, L) * L.development
  const weightedTotal = developmentWeightedTotals(state);

  // 2. Earned seats by largest remainder.
  const earned = apportionLargestRemainder(config.assemblySeats, weightedTotal, ids);

  // 3. Claiming (sink A): pay creditPerSeat for each claimed seat.
  const claimed = {};
  for (const party of parties) {
    const seats = Math.min(earned[party.id], Math.floor(party.credit / config.creditPerSeat));
    party.credit -= seats * config.creditPerSeat;
    claimed[party.id] = seats;
  }

  // 4. Redistribution: unclaimed seats go one at a time to the highest
  // weightedTotal among parties that can still pay (tie -> lower partyId) —
  // rivals who CAN pay scoop your unclaimed seats first. If NO party can
  // pay, fill the vacuum free by largest remainder so the total stays
  // invariant.
  let unclaimed = config.assemblySeats - ids.reduce((sum, id) => sum + claimed[id], 0);
  while (unclaimed > 0) {
    const payers = parties.filter((p) => p.credit >= config.creditPerSeat);
    if (payers.length === 0) {
      const free = apportionLargestRemainder(unclaimed, weightedTotal, ids);
      for (const id of ids) claimed[id] += free[id];
      unclaimed = 0;
      break;
    }
    let best = payers[0]; // payers are ascending, so ties keep the lower id
    for (const p of payers) {
      if (weightedTotal[p.id] > weightedTotal[best.id]) best = p;
    }
    best.credit -= config.creditPerSeat;
    claimed[best.id] += 1;
    unclaimed -= 1;
  }

  // 5. Assign and assert conservation.
  state.assembly.seats = claimed;
  const total = ids.reduce((sum, id) => sum + claimed[id], 0);
  if (total !== config.assemblySeats) {
    throw new Error(`assembly conservation violated: ${total} != ${config.assemblySeats}`);
  }

  // 6. State control reassignment: plurality of development-weighted support.
  const controllerId = pluralityControllerId(state);
  for (const party of parties) {
    party.controlledStates = party.id === controllerId ? [STATE_ID] : [];
  }

  // 7. Majority count (strict majority — exclusive, so at most one party).
  for (const party of parties) {
    if (claimed[party.id] > config.assemblySeats / 2) {
      party.centralMajorities += 1;
    }
  }

  state.currentTerm += 1;
  return { weightedTotal, earned, claimed };
}
