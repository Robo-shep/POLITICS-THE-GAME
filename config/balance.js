export default {
  // ---- Timing ----
  monthCapSeconds: 180, // CEILING: a month resolves the instant all connected players
  //                       have submitted, OR when this timer expires — whichever first.
  monthsPerTerm: 24, // production value; the test config overrides to 6
  termsToWinCentral: 2, // win = 2 central-election majorities (not necessarily consecutive)

  // ---- Assembly ----
  assemblySeats: 50, // fixed total; seats redistribute, are never created or destroyed
  creditPerSeat: 3, // SINK A: credit cost to claim each earned seat at an election

  // ---- Compass / lobby ----
  minSpreadDistance: 0.75, // no two parties within this euclidean compass distance at lobby

  // ---- Vote share (softmax) ----
  wCampaign: 0.01, // campaign is CUMULATIVE MONEY; this weight scales it to
  //                  compass-distance units (1.0 would saturate the softmax)
  wDistance: 1.5, // weight on squared euclidean compass distance
  wDevMatch: 0, // RESERVED — keep 0; the term is undefined until Slice 2
  beta: 2.0, // softmax temperature; higher = small leads more decisive

  // ---- Income (per month) ----
  moneyBase: 50,
  moneyAxisGain: 30, // money  = base + gain * max(0, +theta.econ)
  creditBase: 20,
  creditAxisGain: 15, // credit = base + gain * max(0, -theta.econ)
  devMoneyMultiplier: 40, // plus, per controlled location: mult * development

  // ---- Floors (apply LAST in the income phase; nothing pierces them) ----
  creditFloorPerMonth: 8, // HARD floor on monthly credit income
  moneyStipendPerMonth: 10, // SOFT floor on monthly money income

  // ---- Converter ----
  propagandaRate: 0.6, // credit gained per money spent (modified by the law when active)
  hypocrisyLambda: 0, // RESERVED — Slice 2 pricing multiplier; MUST stay 0 in MVP

  // ---- Law board (exactly one law in the MVP) ----
  lawActivationCost: 10, // one-time credit cost to activate the law
  upkeepBase: 5, // credit per month to hold the law active

  // ---- Restoring force ----
  driftRate: 0.05, // monthly campaign decay: campaign *= (1 - driftRate)

  // ---- Player start ----
  startingMoney: 100,
  startingCredit: 30,

  // ---- Development action ----
  devGainRate: 0.001, // development gained per money spent on `develop`
  devCap: 1.0, // development never exceeds this
};
