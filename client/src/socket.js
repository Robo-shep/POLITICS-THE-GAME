import { io } from 'socket.io-client';

import { SERVER_URL } from './api.js';

export function createSocket(token) {
  return io(SERVER_URL, { auth: { token }, transports: ['websocket'] });
}

// Promise wrapper over socket.io acks — every server handler acks
// { ok: true, ... } or { ok: false, error }.
export function emitAck(socket, event, ...args) {
  return new Promise((resolve) => socket.emit(event, ...args, resolve));
}

// The JWT payload is { sub: userId, username } (base64url-encoded).
export function decodeToken(token) {
  const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const payload = JSON.parse(atob(base64));
  return { userId: payload.sub, username: payload.username };
}
