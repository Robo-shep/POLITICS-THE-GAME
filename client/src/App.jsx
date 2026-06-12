import { useCallback, useEffect, useMemo, useState } from 'react';

import { AuthForm } from './components/AuthForm.jsx';
import { Home } from './components/Home.jsx';
import { Lobby } from './components/Lobby.jsx';
import { Match } from './components/Match.jsx';
import { createSocket, decodeToken, emitAck } from './socket.js';

// View precedence: auth -> (game state ? match : lobby ? lobby : home).
// The server is authoritative; this component only reflects what it sends.
export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('token'));
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [lobby, setLobby] = useState(null);
  const [gameState, setGameState] = useState(null);
  const [config, setConfig] = useState(null);
  const [winnerId, setWinnerId] = useState(null);
  const [notices, setNotices] = useState([]);

  const me = useMemo(() => (token ? decodeToken(token) : null), [token]);

  const addNotice = useCallback((text) => {
    setNotices((prev) => [...prev.slice(-4), { id: Date.now() + Math.random(), text }]);
  }, []);

  const leaveRoom = useCallback(() => {
    // Reload with the stored code cleared: a fresh socket has no room binding.
    localStorage.removeItem('roomCode');
    window.location.reload();
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('roomCode');
    setToken(null);
    setLobby(null);
    setGameState(null);
    setConfig(null);
    setWinnerId(null);
    setNotices([]);
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    const s = createSocket(token);

    s.on('connect', async () => {
      setConnected(true);
      // Refresh or server restart: re-attach to a stored room by code (§7).
      const code = localStorage.getItem('roomCode');
      if (code) {
        const res = await emitAck(s, 'room:join', { code });
        if (!res.ok) localStorage.removeItem('roomCode');
      }
    });
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', (err) => {
      if (err.message === 'unauthorized') logout();
    });
    s.on('lobby:update', setLobby);
    s.on('match:config', setConfig);
    s.on('state:update', setGameState);
    s.on('intent:rejected', ({ month, reason }) =>
      addNotice(`Month ${month}: intent rejected — ${reason}`),
    );
    s.on('match:end', ({ winnerId: id }) => setWinnerId(id));

    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [token, logout, addNotice]);

  const handleAuth = (newToken) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
  };

  const handleRoom = (code) => {
    localStorage.setItem('roomCode', code);
  };

  if (!token) return <AuthForm onAuth={handleAuth} />;
  if (!socket || !connected) {
    return (
      <div className="centered">
        <p>Connecting…</p>
        <button type="button" onClick={logout}>Log out</button>
      </div>
    );
  }

  if (gameState) {
    // match:end sets winnerId live; rejoining a finished match derives it
    // from the snapshot (the winner holds the most central majorities).
    const effectiveWinnerId =
      winnerId ??
      (gameState.phase === 'finished'
        ? [...gameState.parties].sort(
            (a, b) => b.centralMajorities - a.centralMajorities || a.id - b.id,
          )[0].id
        : null);
    return (
      <Match
        socket={socket}
        state={gameState}
        config={config}
        me={me}
        notices={notices}
        winnerId={effectiveWinnerId}
        onLeave={leaveRoom}
      />
    );
  }
  if (lobby && lobby.status === 'lobby') {
    return <Lobby socket={socket} lobby={lobby} me={me} />;
  }
  return <Home socket={socket} me={me} onRoom={handleRoom} onLogout={logout} />;
}
