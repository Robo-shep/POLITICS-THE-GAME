import { useState } from 'react';

import { emitAck } from '../socket.js';

export function Home({ socket, me, onRoom, onLogout }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);

  const create = async () => {
    setError(null);
    const res = await emitAck(socket, 'room:create');
    if (res.ok) onRoom(res.code);
    else setError(res.error);
  };

  const join = async (e) => {
    e.preventDefault();
    setError(null);
    const res = await emitAck(socket, 'room:join', { code: code.trim().toUpperCase() });
    if (res.ok) onRoom(res.code);
    else setError(res.error);
  };

  return (
    <div className="centered">
      <h1>Politics: The Game</h1>
      <p>
        Signed in as <strong>{me.username}</strong>{' '}
        <button type="button" className="link" onClick={onLogout}>log out</button>
      </p>
      <div className="panel">
        <button type="button" onClick={create}>Create a room</button>
        <form onSubmit={join} className="join-form">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Room code"
            maxLength={6}
          />
          <button type="submit" disabled={code.trim().length !== 6}>Join</button>
        </form>
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
