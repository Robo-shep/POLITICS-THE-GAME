// 2D political compass: theta = { econ, auth }, each component in [-1, 1].

export function compassDistance(a, b) {
  return Math.hypot(a.econ - b.econ, a.auth - b.auth);
}

export function squaredCompassDistance(a, b) {
  const dEcon = a.econ - b.econ;
  const dAuth = a.auth - b.auth;
  return dEcon * dEcon + dAuth * dAuth;
}

// Lobby minimum-spread rule: a theta may not lock in within minSpreadDistance
// (euclidean) of any already-locked theta.
export function isSpreadValid(theta, lockedThetas, minSpreadDistance) {
  return lockedThetas.every(
    (locked) => compassDistance(theta, locked) >= minSpreadDistance,
  );
}
