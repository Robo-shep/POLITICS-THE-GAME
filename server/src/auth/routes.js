import bcrypt from 'bcryptjs';
import express from 'express';

import { User } from '../models/User.js';
import { HttpError } from '../middleware/error.js';
import { signToken } from './jwt.js';

const BCRYPT_ROUNDS = 10;

export const authRouter = express.Router();

function requireCredentials(body) {
  const { username, password } = body ?? {};
  if (typeof username !== 'string' || username.trim().length < 3) {
    throw new HttpError(400, 'username must be at least 3 characters');
  }
  if (typeof password !== 'string' || password.length < 6) {
    throw new HttpError(400, 'password must be at least 6 characters');
  }
  return { username: username.trim(), password };
}

authRouter.post('/register', async (req, res, next) => {
  try {
    const { username, password } = requireCredentials(req.body);
    if (await User.exists({ username })) {
      throw new HttpError(409, 'username already taken');
    }
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await User.create({ username, passwordHash });
    res.status(201).json({ token: signToken(user), username: user.username });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const { username, password } = requireCredentials(req.body);
    const user = await User.findOne({ username });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new HttpError(401, 'invalid username or password');
    }
    res.json({ token: signToken(user), username: user.username });
  } catch (err) {
    next(err);
  }
});
