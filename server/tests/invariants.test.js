// The invariants of §10 as a suite. Everything here is pure game logic —
// no server, sockets, or Mongo (the socket-level spread rejection and
// snapshot plumbing are exercised end-to-end by the checkpoint scripts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isSpreadValid } from '../src/game/compass.js';
import { apportionLargestRemainder, runElection } from '../src/game/election.js';
import { resolveMonth } from '../src/game/resolve.js';
import { buildInitialState } from '../src/game/seed.js';
import { SUPPORT_EPSILON } from '../src/game/support.js';

const { default: config } = await import('../../config/balance.test.js');

const PARTIES = [
  { id: 1, userId: 'u1', name: 'Workers United', theta: { econ: -0.7, auth: 0.3 } },
  { id: 2, userId: 'u2', name: 'National Order', theta: { econ: 0.6, auth: 0.5 } },
  { id: 3, userId: 'u3', name: 'Liberty Greens', theta: { econ: -0.5, auth: -0.5 } },
];

function freshState(cfg = config) {
  return buildInitialState(structuredClone(PARTIES), cfg);
}

function assertSupportSums(state) {
  for (const location of state.locations) {
    const sum = Object.values(location.support).reduce((a, b) => a + b, 0);
    assert.ok(
      Math.abs(sum - 1) <= SUPPORT_EPSILON,
      `support sum at ${location.id} is ${sum}`,
    );
  }
}

// P1 campaigns its full pre-income balance into the high-development
// locations each month; P2/P3 are auto-passed. Deterministic by construction.
function campaignIntent(state) {
  const p1 = state.parties.find((p) => p.id === 1);
  const targets = ['L2', 'L4', 'L1'];
  return {
    1: {
      type: 'campaign',
      locationId: targets[state.currentMonth % targets.length],
      spend: Math.max(1, p1.money),
    },
  };
}

describe('support invariant', () => {
  it('sums to 1 ± 1e-9 in every location after every resolved month (incl. an election)', () => {
    const state = freshState();
    const monthlyIntents = [
      { 1: { type: 'law_toggle', activate: true }, 2: { type: 'propaganda', spend: 10 } },
      { 1: { type: 'campaign', locationId: 'L2', spend: 50 }, 3: { type: 'propaganda', spend: 20 } },
      {},
    ];
    for (let month = 0; month < 8; month += 1) {
      resolveMonth(state, monthlyIntents[month % monthlyIntents.length], config);
      assertSupportSums(state);
    }
    assert.ok(state.currentMonth > config.monthsPerTerm, 'run crossed an election');
  });
});

describe('affordability', () => {
  it('an unaffordable money spend is rejected and mutates nothing (≡ pass)', () => {
    const overspend = freshState();
    const baseline = freshState();
    const { rejections } = resolveMonth(
      overspend,
      { 1: { type: 'campaign', locationId: 'L1', spend: 1e9 } },
      config,
    );
    resolveMonth(baseline, {}, config);
    assert.deepEqual(rejections, [{ partyId: 1, reason: 'not enough money' }]);
    assert.deepEqual(overspend, baseline);
  });

  it('an unaffordable credit spend is rejected and mutates nothing (≡ pass)', () => {
    const expensive = { ...config, lawActivationCost: 10_000 };
    const overspend = freshState(expensive);
    const baseline = freshState(expensive);
    const { rejections } = resolveMonth(
      overspend,
      { 1: { type: 'law_toggle', activate: true } },
      expensive,
    );
    resolveMonth(baseline, {}, expensive);
    assert.deepEqual(rejections, [{ partyId: 1, reason: 'not enough credit' }]);
    assert.deepEqual(overspend, baseline);
  });

  it('balances never go negative across a full match', () => {
    const state = freshState();
    for (let month = 0; month < 80; month += 1) {
      const { winnerId } = resolveMonth(state, campaignIntent(state), config);
      for (const p of state.parties) {
        assert.ok(p.money >= 0 && p.credit >= 0, `P${p.id} balance negative at month ${month}`);
      }
      if (winnerId != null) break;
    }
  });
});

describe('income floors', () => {
  it('monthly income never lands below the floors', () => {
    // Zero out every income source so only the floors remain.
    const bare = {
      ...config,
      moneyBase: 0,
      moneyAxisGain: 0,
      creditBase: 0,
      creditAxisGain: 0,
      devMoneyMultiplier: 0,
    };
    const state = freshState(bare);
    const before = state.parties.map((p) => ({ money: p.money, credit: p.credit }));
    resolveMonth(state, {}, bare);
    state.parties.forEach((p, i) => {
      assert.equal(p.money - before[i].money, bare.moneyStipendPerMonth);
      assert.equal(p.credit - before[i].credit, bare.creditFloorPerMonth);
    });
  });
});

describe('assembly conservation', () => {
  it('Σ seats == assemblySeats after a normal election', () => {
    const state = freshState();
    const { claimed } = runElection(state, config);
    assert.equal(
      Object.values(claimed).reduce((s, n) => s + n, 0),
      config.assemblySeats,
    );
  });

  it('Σ seats == assemblySeats when NO party can pay (free fill)', () => {
    const state = freshState();
    for (const p of state.parties) p.credit = 0;
    const { claimed } = runElection(state, config);
    assert.equal(
      Object.values(claimed).reduce((s, n) => s + n, 0),
      config.assemblySeats,
    );
    assert.ok(state.parties.every((p) => p.credit === 0), 'free fill charged credit');
  });

  it('Σ seats == assemblySeats under partial payment + scooping', () => {
    const state = freshState();
    state.parties.find((p) => p.id === 1).credit = 7;
    state.parties.find((p) => p.id === 2).credit = 0;
    state.parties.find((p) => p.id === 3).credit = 4;
    const { claimed } = runElection(state, config);
    assert.equal(
      Object.values(claimed).reduce((s, n) => s + n, 0),
      config.assemblySeats,
    );
  });
});

describe('determinism', () => {
  it('resolveMonth on cloned identical inputs is deep-equal', () => {
    const state = freshState();
    resolveMonth(state, { 1: { type: 'law_toggle', activate: true } }, config); // non-trivial base
    const intents = {
      1: { type: 'campaign', locationId: 'L2', spend: 40 },
      2: { type: 'propaganda', spend: 25 },
      3: { type: 'develop', locationId: 'L1', spend: 10 },
    };
    const a = resolveMonth(structuredClone(state), structuredClone(intents), config);
    const b = resolveMonth(structuredClone(state), structuredClone(intents), config);
    assert.deepEqual(a, b);
  });
});

describe('tie-breaks', () => {
  it('identical weightedTotal -> lower partyId wins the contested seat', () => {
    assert.deepEqual(apportionLargestRemainder(3, { 1: 1, 2: 1 }, [1, 2]), { 1: 2, 2: 1 });
    assert.deepEqual(
      apportionLargestRemainder(50, { 1: 5, 2: 5, 3: 5 }, [1, 2, 3]),
      { 1: 17, 2: 17, 3: 16 },
    );
  });
});

describe('spread rule', () => {
  it('a theta within minSpreadDistance of a locked party is rejected', () => {
    const locked = [{ econ: 0.6, auth: 0.5 }];
    assert.equal(isSpreadValid({ econ: 0.55, auth: 0.45 }, locked, config.minSpreadDistance), false);
    assert.equal(isSpreadValid({ econ: -0.5, auth: -0.5 }, locked, config.minSpreadDistance), true);
    // Boundary: exactly minSpreadDistance away must be allowed ("within").
    assert.equal(
      isSpreadValid({ econ: 0.6 - config.minSpreadDistance, auth: 0.5 }, locked, config.minSpreadDistance),
      true,
    );
  });
});

describe('full match', () => {
  it('a scripted match on the test config terminates with exactly one winner', () => {
    const state = freshState();
    let winner = null;
    for (let month = 0; month < 80 && winner == null; month += 1) {
      ({ winnerId: winner } = resolveMonth(state, campaignIntent(state), config));
    }
    assert.notEqual(winner, null, 'match did not terminate within 80 months');
    const champions = state.parties.filter(
      (p) => p.centralMajorities >= config.termsToWinCentral,
    );
    assert.equal(champions.length, 1);
    assert.equal(champions[0].id, winner);
    assert.equal(state.phase, 'finished');
  });
});
