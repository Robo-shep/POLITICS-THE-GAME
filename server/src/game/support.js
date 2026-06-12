import { squaredCompassDistance } from './compass.js';

export const SUPPORT_EPSILON = 1e-9;

// score(p, L) = wCampaign * campaign[p][L]
//             - wDistance * squaredDistance(p.theta, L.theta)
//             + wDevMatch * 0   (reserved term — undefined until Slice 2)
export function partyScore(party, location, config) {
  const campaign = party.campaign[location.id] ?? 0;
  return (
    config.wCampaign * campaign -
    config.wDistance * squaredCompassDistance(party.theta, location.theta) +
    config.wDevMatch * 0
  );
}

// share(p, L) = softmax over parties of (beta * score(p, L)).
// Iteration is in ascending partyId order (determinism rule §6); the max score
// is subtracted before exponentiating for numerical stability.
export function computeLocationSupport(parties, location, config) {
  const ordered = sortByPartyId(parties);
  const scores = ordered.map((p) => config.beta * partyScore(p, location, config));
  const maxScore = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - maxScore));
  const total = exps.reduce((sum, e) => sum + e, 0);

  const support = {};
  ordered.forEach((p, i) => {
    support[p.id] = exps[i] / total;
  });
  return normalizeSupport(support);
}

// Stored support is a cache of the softmax, never a second source of truth.
export function recomputeSupport(state, config) {
  for (const location of state.locations) {
    location.support = computeLocationSupport(state.parties, location, config);
  }
}

// Renormalize so shares sum to exactly 1 (asserted elsewhere with epsilon).
export function normalizeSupport(support) {
  const total = Object.values(support).reduce((sum, s) => sum + s, 0);
  for (const partyId of Object.keys(support)) {
    support[partyId] /= total;
  }
  return support;
}

// weightedTotal[p] = Σ over locations of share(p, L) * L.development
export function developmentWeightedTotals(state) {
  const totals = {};
  for (const party of sortByPartyId(state.parties)) {
    totals[party.id] = 0;
  }
  for (const location of state.locations) {
    for (const party of sortByPartyId(state.parties)) {
      totals[party.id] += (location.support[party.id] ?? 0) * location.development;
    }
  }
  return totals;
}

// Plurality of development-weighted support; tie breaks to lower partyId.
export function pluralityControllerId(state) {
  const totals = developmentWeightedTotals(state);
  let winnerId = null;
  let best = -Infinity;
  for (const party of sortByPartyId(state.parties)) {
    if (totals[party.id] > best) {
      best = totals[party.id];
      winnerId = party.id;
    }
  }
  return winnerId;
}

export function sortByPartyId(parties) {
  return [...parties].sort((a, b) => a.id - b.id);
}
