import { verifyToken } from '../auth/jwt.js';
import { registerLobbyHandlers } from './lobby.js';
import { registerMatchHandlers } from './match.js';

export function setupSockets(io, config) {
  // JWT rides the socket handshake (§7); unauthenticated sockets never connect.
  io.use((socket, next) => {
    try {
      socket.data.user = verifyToken(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    // Per-user room so private messages (e.g. intent rejections) can target
    // every socket of one player without tracking socket ids.
    socket.join(`user:${socket.data.user.userId}`);
    registerLobbyHandlers(io, socket, config);
    registerMatchHandlers(io, socket);
  });
}
