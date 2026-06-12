import { STATE_ID } from './state.js';

// The four actions (§5.4), applied during phase 2 of resolveMonth in
// ascending partyId order. Validation here is the authoritative check
// (legality + affordability) — client-side validation is UX, not security
// (§2.1). Each handler returns null on success or a rejection reason string;
// a rejection consumes the party's intent for the month and reaches the
// client as a message, never an exception.

// Effective rate = config.propagandaRate + (law active ? law.delta : 0).
export function effectivePropagandaRate(state, config) {
  const law = state.laws.find((l) => l.coefficient === 'propagandaRate');
  return config.propagandaRate + (law?.active ? law.delta : 0);
}

function isValidSpend(spend) {
  return typeof spend === 'number' && Number.isFinite(spend) && spend > 0;
}

function findLocation(state, locationId) {
  return state.locations.find((l) => l.id === locationId) ?? null;
}

const handlers = {
  pass() {
    return null;
  },

  // Allowed in ANY location — the vote engine.
  campaign(state, party, intent) {
    const location = findLocation(state, intent.locationId);
    if (!location) return `unknown location "${intent.locationId}"`;
    if (!isValidSpend(intent.spend)) return 'spend must be a positive number';
    if (intent.spend > party.money) return 'not enough money';
    party.money -= intent.spend;
    party.campaign[location.id] = (party.campaign[location.id] ?? 0) + intent.spend;
    return null;
  },

  // The pure money->credit converter, nothing else.
  propaganda(state, party, intent, config) {
    if (!isValidSpend(intent.spend)) return 'spend must be a positive number';
    if (intent.spend > party.money) return 'not enough money';
    party.money -= intent.spend;
    party.credit += intent.spend * effectivePropagandaRate(state, config);
    return null;
  },

  // ONLY in locations of a state the party controls. Single-state MVP: every
  // location belongs to S1, so the check is control of S1.
  develop(state, party, intent, config) {
    const location = findLocation(state, intent.locationId);
    if (!location) return `unknown location "${intent.locationId}"`;
    if (!party.controlledStates.includes(STATE_ID)) {
      return 'develop is only allowed in states your party controls';
    }
    if (!isValidSpend(intent.spend)) return 'spend must be a positive number';
    if (intent.spend > party.money) return 'not enough money';
    party.money -= intent.spend;
    location.development = Math.min(
      config.devCap,
      location.development + intent.spend * config.devGainRate,
    );
    return null;
  },

  // Activate: law must be inactive (conflicting activations in one month:
  // first in ascending partyId order succeeds, later ones land here — §6).
  // Release: only the holder, no refund.
  law_toggle(state, party, intent, config) {
    const law = state.laws[0]; // exactly one law in the MVP
    if (typeof intent.activate !== 'boolean') return 'activate must be true or false';
    if (intent.activate) {
      if (law.active) return 'the law is already active';
      if (party.credit < config.lawActivationCost) return 'not enough credit';
      party.credit -= config.lawActivationCost;
      law.active = true;
      law.heldBy = party.id;
    } else {
      if (law.heldBy !== party.id) return 'only the holder can release the law';
      law.active = false;
      law.heldBy = null;
    }
    return null;
  },
};

// Returns null on success or a rejection reason string.
export function applyIntent(state, party, intent, config) {
  if (!intent || typeof intent !== 'object' || typeof intent.type !== 'string') {
    return 'malformed intent';
  }
  const handler = handlers[intent.type];
  if (!handler) return `unknown intent type "${intent.type}"`;
  return handler(state, party, intent, config);
}
