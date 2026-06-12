export const PARTY_COLORS = ['#e4572e', '#3b8ea5', '#7cb518', '#9b5de5'];

const SIZE = 320;

const toX = (econ) => ((econ + 1) / 2) * SIZE;
const toY = (auth) => SIZE - ((auth + 1) / 2) * SIZE; // +auth is up

function clamp(v) {
  return Math.max(-1, Math.min(1, v));
}

// Click-on-compass theta picker. lockedPlayers' positions render with their
// min-spread exclusion circles — display only; the server enforces the rule.
export function CompassPicker({ theta, onChange, lockedPlayers, minSpreadDistance, disabled }) {
  const pick = (e) => {
    if (disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * SIZE;
    const y = ((e.clientY - rect.top) / rect.height) * SIZE;
    onChange({
      econ: clamp(Math.round(((x / SIZE) * 2 - 1) * 100) / 100),
      auth: clamp(Math.round((((SIZE - y) / SIZE) * 2 - 1) * 100) / 100),
    });
  };

  return (
    <div className="compass">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="compass-svg"
        onClick={pick}
        role="img"
        aria-label="political compass picker"
      >
        <rect width={SIZE} height={SIZE} className="compass-bg" />
        <line x1={SIZE / 2} y1={0} x2={SIZE / 2} y2={SIZE} className="compass-axis" />
        <line x1={0} y1={SIZE / 2} x2={SIZE} y2={SIZE / 2} className="compass-axis" />
        <text x={SIZE - 4} y={SIZE / 2 - 6} textAnchor="end" className="compass-label">econ +</text>
        <text x={4} y={SIZE / 2 - 6} className="compass-label">econ −</text>
        <text x={SIZE / 2 + 6} y={12} className="compass-label">auth +</text>
        <text x={SIZE / 2 + 6} y={SIZE - 6} className="compass-label">auth −</text>

        {lockedPlayers.map((p, i) => (
          <g key={p.userId}>
            <circle
              cx={toX(p.theta.econ)}
              cy={toY(p.theta.auth)}
              r={(minSpreadDistance / 2) * SIZE}
              className="compass-spread"
            />
            <circle
              cx={toX(p.theta.econ)}
              cy={toY(p.theta.auth)}
              r={6}
              fill={PARTY_COLORS[i % PARTY_COLORS.length]}
            />
            <text
              x={toX(p.theta.econ) + 9}
              y={toY(p.theta.auth) + 4}
              className="compass-label"
            >
              {p.partyName}
            </text>
          </g>
        ))}

        {theta && (
          <circle
            cx={toX(theta.econ)}
            cy={toY(theta.auth)}
            r={7}
            className="compass-pick"
          />
        )}
      </svg>

      <div className="compass-sliders">
        <label>
          econ {theta.econ.toFixed(2)}
          <input
            type="range"
            min={-1}
            max={1}
            step={0.05}
            value={theta.econ}
            disabled={disabled}
            onChange={(e) => onChange({ ...theta, econ: Number(e.target.value) })}
          />
        </label>
        <label>
          auth {theta.auth.toFixed(2)}
          <input
            type="range"
            min={-1}
            max={1}
            step={0.05}
            value={theta.auth}
            disabled={disabled}
            onChange={(e) => onChange({ ...theta, auth: Number(e.target.value) })}
          />
        </label>
      </div>
    </div>
  );
}
