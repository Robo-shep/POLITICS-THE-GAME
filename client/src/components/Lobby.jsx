import { useState } from 'react';

import { emitAck } from '../socket.js';
import { CompassPicker, PARTY_COLORS } from './CompassPicker.jsx';

export function Lobby({ socket, lobby, me }) {
  const [partyName, setPartyName] = useState('');
  const [theta, setTheta] = useState({ econ: 0, auth: 0 });
  const [error, setError] = useState(null);

  const self = lobby.players.find((p) => p.userId === me.userId);
  // Lock order becomes partyId at start, so colors here match the match screen.
  const lockedPlayers = lobby.players
    .filter((p) => p.locked)
    .sort((a, b) => a.lockOrder - b.lockOrder);
  const isHost = lobby.hostUserId === me.userId;
  const allLocked = lobby.players.length >= 2 && lobby.players.every((p) => p.locked);

  const lock = async (e) => {
    e.preventDefault();
    setError(null);
    const res = await emitAck(socket, 'lobby:lockTheta', { partyName, theta });
    if (!res.ok) setError(res.error);
  };

  const start = async () => {
    setError(null);
    const res = await emitAck(socket, 'room:start');
    if (!res.ok) setError(res.error);
  };

  return (
    <div className="lobby">
      <h1>
        Lobby <code className="room-code">{lobby.code}</code>
      </h1>
      <p>Share the code — 2 to 4 players. Pick a platform at least {lobby.minSpreadDistance} away from every locked party (shaded circles).</p>

      <div className="lobby-grid">
        <CompassPicker
          theta={theta}
          onChange={setTheta}
          lockedPlayers={lockedPlayers}
          minSpreadDistance={lobby.minSpreadDistance}
          disabled={self?.locked}
        />

        <div className="panel">
          <h2>Players</h2>
          <ul className="roster">
            {lobby.players.map((p, i) => (
              <li key={p.userId}>
                <span
                  className="chip"
                  style={{ background: p.locked ? PARTY_COLORS[lockedPlayers.indexOf(p) % PARTY_COLORS.length] : '#666' }}
                />
                {p.username}
                {p.userId === lobby.hostUserId && ' (host)'}
                {p.locked
                  ? ` — ${p.partyName} (${p.theta.econ.toFixed(2)}, ${p.theta.auth.toFixed(2)})`
                  : ' — picking…'}
                {!p.connected && ' [disconnected]'}
              </li>
            ))}
          </ul>

          {!self?.locked && (
            <form onSubmit={lock} className="lock-form">
              <label>
                Party name
                <input
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  required
                  maxLength={32}
                />
              </label>
              <button type="submit">
                Lock in at ({theta.econ.toFixed(2)}, {theta.auth.toFixed(2)})
              </button>
            </form>
          )}
          {self?.locked && <p>Position locked. Waiting for the host to start…</p>}

          {isHost && (
            <button type="button" onClick={start} disabled={!allLocked}>
              Start match
            </button>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    </div>
  );
}
