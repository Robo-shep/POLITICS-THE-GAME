import http from 'node:http';
import { fileURLToPath } from 'node:url';

import cors from 'cors';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';

import { authRouter } from './auth/routes.js';
import { connectDb } from './db.js';
import { env, loadBalanceConfig } from './env.js';
import { resumeActiveMatches } from './match/resume.js';
import { errorMiddleware } from './middleware/error.js';
import { setupSockets } from './sockets/index.js';

// Builds and starts the full server; returns handles so tests/scripts can run
// it in-process on an ephemeral port (port: 0).
export async function startServer({ port = env.port, mongodbUri = env.mongodbUri } = {}) {
  await connectDb(mongodbUri);
  const config = await loadBalanceConfig();

  const app = express();
  app.use(cors({ origin: env.clientOrigin }));
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use(errorMiddleware);

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, { cors: { origin: env.clientOrigin } });
  setupSockets(io, config);
  // Resume interrupted matches before accepting connections, so a rejoining
  // player always finds their room.
  await resumeActiveMatches(io);

  await new Promise((resolve) => httpServer.listen(port, resolve));
  return { httpServer, io, port: httpServer.address().port, config };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await startServer();
  console.log(`[server] listening on :${port} (${env.gameConfig} config)`);
}
