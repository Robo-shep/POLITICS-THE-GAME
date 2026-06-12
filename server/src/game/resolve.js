import { applyIntent } from './actions.js';
import { runElection } from './election.js';
import { STATE_ID } from './state.js';
import { recomputeSupport, sortByPartyId, SUPPORT_EPSILON } from './support.js';

export const PASS_INTENT = Object.freeze({ type: 'pass' });

// The monthly loop (§5.6) — phase order is game rules, do not reorder.
// Deterministic (§2.2): identical (state, intents, config) produce identical
// output; no randomness, all order-sensitive iteration in ascending partyId
// order (§6). Mutates and returns state. Snapshot + broadcast are the
// caller's job (match/loop.js) so resolution stays pure.
//
// intents: { [partyId]: intent } — a missing entry is an auto-pass, so
// resolution never blocks on disconnected players (§5.4, §7).
export function resolveMonth(state, intents, config) {
  const rejections = [];
  const parties = sortByPartyId(state.parties);

  // 1. Income — precedes intents so this month's earnings are spendable.
  for (const party of parties) {
    let money = config.moneyBase + config.moneyAxisGain * Math.max(0, party.theta.econ);
    let credit = config.creditBase + config.creditAxisGain * Math.max(0, -party.theta.econ);
    // Per controlled location: mult * development. Single-state MVP:
    // controlling S1 means every location counts.
    if (party.controlledStates.includes(STATE_ID)) {
      for (const location of state.locations) {
        money += config.devMoneyMultiplier * location.development;
      }
    }
    // Floors apply LAST, to the monthly income amounts — nothing pierces
    // them; then the amounts add to balances (§5.6.1).
    money = Math.max(money, config.moneyStipendPerMonth);
    credit = Math.max(credit, config.creditFloorPerMonth);
    party.money += money;
    party.credit += credit;
  }

  // 2. Intents, applied in ascending partyId order (§6). A rejection consumes
  // the party's intent for the month and becomes a client message.
  for (const party of parties) {
    const intent = intents[party.id] ?? PASS_INTENT;
    const reason = applyIntent(state, party, intent, config);
    if (reason) rejections.push({ partyId: party.id, reason });
  }

  // 3. Law upkeep — follows intents so a player can refill credit via
  // propaganda before the bill. An unpayable bill lapses the law.
  for (const law of state.laws) {
    if (!law.active) continue;
    const holder = parties.find((p) => p.id === law.heldBy);
    if (holder && holder.credit >= config.upkeepBase) {
      holder.credit -= config.upkeepBase;
    } else {
      law.active = false;
      law.heldBy = null;
    }
  }

  // 4. Drift = campaign decay; there is no other drift mechanism.
  for (const party of parties) {
    for (const location of state.locations) {
      if (party.campaign[location.id] !== undefined) {
        party.campaign[location.id] *= 1 - config.driftRate;
      }
    }
  }

  // 5. Recompute support for every location (stored support is a cache of
  // the softmax, never a second source of truth) and assert the invariant.
  recomputeSupport(state, config);
  assertSupportSums(state);

  // 6. Election (§5.7).
  let election = null;
  if (state.currentMonth > 0 && state.currentMonth % config.monthsPerTerm === 0) {
    election = runElection(state, config);
  }

  // 7. Win check (§5.8): first party to termsToWinCentral majorities, not
  // necessarily consecutive. Majorities are exclusive, so at most one party
  // can cross per election. Then increment month.
  let winnerId = null;
  for (const party of parties) {
    if (party.centralMajorities >= config.termsToWinCentral) {
      winnerId = party.id;
      break;
    }
  }
  if (winnerId != null) state.phase = 'finished';
  state.currentMonth += 1;

  return { state, rejections, election, winnerId };
}

function assertSupportSums(state) {
  for (const location of state.locations) {
    const sum = Object.values(location.support).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 1) > SUPPORT_EPSILON) {
      throw new Error(`support invariant violated at ${location.id}: sum=${sum}`);
    }
  }
}
