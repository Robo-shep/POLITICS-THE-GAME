// State shapes and seed data. The single MVP state S1 contains all five
// locations; controlledStates references it by id.

export const STATE_ID = 'S1';

export const SEED_LOCATIONS = [
  { id: 'L1', name: 'Industrial Belt', theta: { econ: -0.6, auth: 0.2 }, development: 0.7 },
  { id: 'L2', name: 'Capital District', theta: { econ: 0.3, auth: 0.4 }, development: 0.9 },
  { id: 'L3', name: 'Rural Heartland', theta: { econ: 0.4, auth: 0.6 }, development: 0.3 },
  { id: 'L4', name: 'Coastal Tech Hub', theta: { econ: 0.6, auth: -0.5 }, development: 0.8 },
  { id: 'L5', name: 'University Town', theta: { econ: -0.5, auth: -0.6 }, development: 0.5 },
];

// partyId is an integer assigned in lobby lock order; all determinism rules
// (intent order, tie-breaks) key off ascending partyId.
export function createParty({ id, userId, name, theta }, config) {
  return {
    id,
    userId,
    name,
    theta: { econ: theta.econ, auth: theta.auth }, // immutable after lobby
    money: config.startingMoney,
    credit: config.startingCredit,
    controlledStates: [],
    campaign: {}, // locationId -> cumulative money invested; decays monthly
    centralMajorities: 0,
  };
}

// The laws array holds one law in the MVP but stays an array — the full game
// has a catalog.
export function createLaws() {
  return [
    {
      id: 'propaganda_boost',
      coefficient: 'propagandaRate',
      delta: 0.4,
      active: false,
      heldBy: null,
    },
  ];
}

export function createMatchState(parties, config) {
  return {
    locations: SEED_LOCATIONS.map((l) => ({
      ...l,
      theta: { ...l.theta },
      support: {},
    })),
    parties,
    laws: createLaws(),
    assembly: {
      // all seats start unassigned at 0; the first election populates them
      seats: Object.fromEntries(parties.map((p) => [p.id, 0])),
      total: config.assemblySeats,
    },
    currentTerm: 0,
    currentMonth: 0,
    phase: 'intent',
  };
}
