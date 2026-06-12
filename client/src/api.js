export const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? 'http://localhost:3001';

async function authRequest(path, body) {
  const res = await fetch(`${SERVER_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `request failed (${res.status})`);
  return data;
}

export const registerUser = (username, password) =>
  authRequest('/api/auth/register', { username, password });

export const loginUser = (username, password) =>
  authRequest('/api/auth/login', { username, password });
