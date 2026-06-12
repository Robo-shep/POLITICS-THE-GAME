import jwt from 'jsonwebtoken';

import { env } from '../env.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, username: user.username }, env.jwtSecret, {
    expiresIn: '7d',
  });
}

// Returns { userId, username }; throws on invalid/missing token.
export function verifyToken(token) {
  const payload = jwt.verify(token, env.jwtSecret);
  return { userId: payload.sub, username: payload.username };
}
