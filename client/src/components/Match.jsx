import { PARTY_COLORS } from './CompassPicker.jsx';
import { IntentForm } from './IntentForm.jsx';
import { LocationCard } from './LocationCard.jsx';

const colorOf = (partyId) => PARTY_COLORS[(partyId - 1) % PARTY_COLORS.length];

export function Match({ socket, state, config, me, notices, winnerId, onLeave }) {
  const parties = [...state.parties].sort((a, b) => a.id - b.id);
  const myParty = parties.find((p) => p.userId === me.userId);
  const winner = winnerId != null ? parties.find((p) => p.id === winnerId) : null;
  const law = state.laws[0];
  const lawHolder = law.heldBy != null ? parties.find((p) => p.id === law.heldBy) : null;
  const roomCode = localStorage.getItem('roomCode');

  // Election resolves during the month where currentMonth % monthsPerTerm === 0.
  const nextElection = config
    ? state.currentMonth === 0
      ? config.monthsPerTerm
      : Math.ceil(state.currentMonth / config.monthsPerTerm) * config.monthsPerTerm
    : null;

  return (
    <div className="match">
      <header className="match-header">
        <h1>
          Politics <code className="room-code">{roomCode}</code>
        </h1>
        <div className="match-clock">
          Term {state.currentTerm} · Month {state.currentMonth}
          {nextElection != null && state.phase !== 'finished' && (
            <span className="muted"> · election resolves month {nextElection}</span>
          )}
        </div>
      </header>

      {winner && (
        <div className="banner winner-banner">
          <strong style={{ color: colorOf(winner.id) }}>{winner.name}</strong> wins the match
          with {winner.centralMajorities} central majorities!
          <button type="button" onClick={onLeave}>Leave room</button>
        </div>
      )}

      {notices.length > 0 && (
        <ul className="notices">
          {notices.map((n) => (
            <li key={n.id}>{n.text}</li>
          ))}
        </ul>
      )}

      <div className="match-grid">
        <section className="locations">
          {state.locations.map((location) => (
            <LocationCard
              key={location.id}
              location={location}
              parties={parties}
              myParty={myParty}
              colorOf={colorOf}
            />
          ))}
        </section>

        <aside className="sidebar">
          {myParty ? (
            <div className="panel">
              <h2 style={{ color: colorOf(myParty.id) }}>{myParty.name}</h2>
              <p className="muted">
                θ ({myParty.theta.econ.toFixed(2)}, {myParty.theta.auth.toFixed(2)})
                {myParty.controlledStates.length > 0 && ' · controls S1'}
              </p>
              <div className="currencies">
                <div>
                  <span className="currency-label">Money</span>
                  <strong>{myParty.money.toFixed(0)}</strong>
                </div>
                <div>
                  <span className="currency-label">Credit</span>
                  <strong>{myParty.credit.toFixed(1)}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="panel">Spectating — you are not a party in this match.</div>
          )}

          <div className="panel">
            <h2>Assembly ({state.assembly.total} seats)</h2>
            <div className="seat-bar">
              {parties.map((p) => (
                <div
                  key={p.id}
                  style={{
                    width: `${((state.assembly.seats[p.id] ?? 0) / state.assembly.total) * 100}%`,
                    background: colorOf(p.id),
                  }}
                  title={`${p.name}: ${state.assembly.seats[p.id] ?? 0}`}
                />
              ))}
            </div>
            <ul className="legend">
              {parties.map((p) => (
                <li key={p.id}>
                  <span className="chip" style={{ background: colorOf(p.id) }} />
                  {p.name}: {state.assembly.seats[p.id] ?? 0} seats
                  {p.centralMajorities > 0 && ` · ${p.centralMajorities} majorit${p.centralMajorities > 1 ? 'ies' : 'y'}`}
                </li>
              ))}
            </ul>
            {config && (
              <p className="muted">Claiming a seat costs {config.creditPerSeat} credit at each election.</p>
            )}
          </div>

          <div className="panel">
            <h2>Law: propaganda boost</h2>
            <p>
              {law.active ? (
                <>
                  <strong>Active</strong>, held by{' '}
                  <span style={{ color: colorOf(lawHolder.id) }}>{lawHolder.name}</span>
                  {config && <span className="muted"> · upkeep {config.upkeepBase} credit/month</span>}
                </>
              ) : (
                <>
                  Inactive{config && ` · activate for ${config.lawActivationCost} credit`}
                </>
              )}
            </p>
            <p className="muted">+{law.delta} to the propaganda rate while active.</p>
          </div>

          {myParty && state.phase !== 'finished' && (
            <IntentForm
              socket={socket}
              state={state}
              config={config}
              myParty={myParty}
              law={law}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
