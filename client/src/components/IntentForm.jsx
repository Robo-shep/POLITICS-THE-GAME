import { useEffect, useState } from 'react';

import { emitAck } from '../socket.js';

// One intent per month; resubmitting before resolution overwrites
// (last-write-wins). Validation here is hints only — the server is the
// authority and its rejection arrives as a notice after resolution.
export function IntentForm({ socket, state, config, myParty, law }) {
  const [type, setType] = useState('campaign');
  const [locationId, setLocationId] = useState(state.locations[0].id);
  const [spend, setSpend] = useState(50);
  const [status, setStatus] = useState(null);

  // New month: clear the "submitted" indicator.
  useEffect(() => setStatus(null), [state.currentMonth]);

  const controlsState = myParty.controlledStates.length > 0;
  const holdsLaw = law.heldBy === myParty.id;
  const needsLocation = type === 'campaign' || type === 'develop';
  const needsSpend = needsLocation || type === 'propaganda';

  const submit = async (e) => {
    e.preventDefault();
    const intent = { type };
    if (needsLocation) intent.locationId = locationId;
    if (needsSpend) intent.spend = Number(spend);
    if (type === 'law_toggle') intent.activate = !holdsLaw;

    const res = await emitAck(socket, 'intent:submit', intent);
    setStatus(
      res.ok
        ? { kind: 'ok', text: `Intent in for month ${state.currentMonth} — resubmit to change it.` }
        : { kind: 'error', text: res.error },
    );
  };

  return (
    <form className="panel intent-form" onSubmit={submit}>
      <h2>Month {state.currentMonth} intent</h2>

      <label>
        Action
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="campaign">Campaign (money → votes)</option>
          <option value="propaganda">Propaganda (money → credit)</option>
          <option value="develop" disabled={!controlsState}>
            Develop {controlsState ? '' : '(requires state control)'}
          </option>
          <option value="law_toggle" disabled={law.active && !holdsLaw}>
            {holdsLaw ? 'Release the law' : 'Activate the law'}
          </option>
          <option value="pass">Pass</option>
        </select>
      </label>

      {needsLocation && (
        <label>
          Location
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            {state.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.id} — {l.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {needsSpend && (
        <label>
          Spend (money, {myParty.money.toFixed(0)} available)
          <input
            type="number"
            min={1}
            step={1}
            value={spend}
            onChange={(e) => setSpend(e.target.value)}
            required
          />
        </label>
      )}

      {type === 'law_toggle' && config && (
        <p className="muted">
          {holdsLaw
            ? 'Releases the law — no refund.'
            : `Costs ${config.lawActivationCost} credit (you have ${myParty.credit.toFixed(1)}).`}
        </p>
      )}

      <button type="submit">Submit intent</button>
      {status && <p className={status.kind === 'ok' ? 'ok' : 'error'}>{status.text}</p>}
      {config && (
        <p className="muted">
          The month resolves when everyone has submitted, or after {config.monthCapSeconds}s.
        </p>
      )}
    </form>
  );
}
