export function LocationCard({ location, parties, myParty, colorOf }) {
  const myCampaign = myParty ? (myParty.campaign[location.id] ?? 0) : 0;

  return (
    <div className="panel location-card">
      <h3>
        {location.name} <span className="muted">{location.id}</span>
      </h3>
      <p className="muted">
        θ ({location.theta.econ.toFixed(2)}, {location.theta.auth.toFixed(2)}) · development{' '}
        {location.development.toFixed(2)}
      </p>
      <div className="dev-bar">
        <div style={{ width: `${location.development * 100}%` }} />
      </div>

      <div className="support-bars">
        {parties.map((p) => {
          const share = location.support[p.id] ?? 0;
          return (
            <div key={p.id} className="support-row">
              <span className="support-name" style={{ color: colorOf(p.id) }}>
                {p.name}
              </span>
              <div className="support-track">
                <div
                  className="support-fill"
                  style={{ width: `${share * 100}%`, background: colorOf(p.id) }}
                />
              </div>
              <span className="support-pct">{(share * 100).toFixed(1)}%</span>
            </div>
          );
        })}
      </div>

      {myCampaign > 0 && (
        <p className="muted">Your cumulative campaign here: {myCampaign.toFixed(1)}</p>
      )}
    </div>
  );
}
