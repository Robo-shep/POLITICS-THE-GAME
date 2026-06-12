import 'dotenv/config';

const jwtSecret = process.env.JWT_SECRET ?? 'dev-secret-change-me';
if (jwtSecret === 'dev-secret-change-me') {
  console.warn('[env] JWT_SECRET not set — using an insecure dev fallback');
}

export const env = {
  port: Number(process.env.PORT ?? 3001),
  mongodbUri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/politics',
  jwtSecret,
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  // GAME_CONFIG=test selects config/balance.test.js (elections every 6 months)
  gameConfig: process.env.GAME_CONFIG === 'test' ? 'test' : 'production',
};

export async function loadBalanceConfig() {
  const module =
    env.gameConfig === 'test'
      ? await import('../../config/balance.test.js')
      : await import('../../config/balance.js');
  return module.default;
}
