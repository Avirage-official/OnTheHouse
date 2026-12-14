// A small creator who sprints at the door, trips on the doorstep, and lies there for a moment.
export function Figure() {
  return (
    <>
          <svg viewBox="0 0 64 100" width="88" height="137">
            <g className="gl-arm back" style={{ transformOrigin: "26px 33px" }}>
              <line x1="26" y1="33" x2="26" y2="58" stroke="#e0b088" strokeWidth="7" strokeLinecap="round" />
            </g>
            <g className="gl-leg back" style={{ transformOrigin: "27px 60px" }}>
              <line x1="27" y1="60" x2="27" y2="90" stroke="#2b1b12" strokeWidth="9" strokeLinecap="round" />
              <ellipse cx="31" cy="94" rx="9" ry="5" fill="#fff8e6" stroke="#2b1b12" strokeWidth="2" />
            </g>
            <g className="gl-leg front" style={{ transformOrigin: "35px 60px" }}>
              <line x1="35" y1="60" x2="35" y2="90" stroke="#2b1b12" strokeWidth="9" strokeLinecap="round" />
              <ellipse cx="39" cy="94" rx="9" ry="5" fill="#fff8e6" stroke="#2b1b12" strokeWidth="2" />
            </g>
            <rect x="19" y="26" width="26" height="38" rx="11" fill="#e8432e" />
            <rect x="24" y="44" width="16" height="11" rx="3" fill="#2b1b12" />
            <circle cx="32" cy="49.5" r="3.6" fill="#ffc72c" />
            <circle cx="33" cy="14" r="11" fill="#f3c9a0" />
            <path d="M22 13c0-8 6-12 12-12s10 4 10 10c-4-3-9-4-13-3-4 1-7 3-9 5z" fill="#2b1b12" />
            <circle cx="38" cy="15" r="1.7" fill="#2b1b12" />
            <g className="gl-arm front" style={{ transformOrigin: "38px 33px" }}>
              <line x1="38" y1="33" x2="38" y2="58" stroke="#f3c9a0" strokeWidth="7" strokeLinecap="round" />
            </g>
          </svg>
          <span className="gl-star s1">✦</span>
          <span className="gl-star s2">✦</span>
    </>
  );
}

export default function Runner() {
  return (
    <div className="gl-lane" aria-hidden="true">
      <div className="gl-run-x">
        <div className="gl-run-fall">
          <Figure />
        </div>
        <i className="gl-dust d1" /><i className="gl-dust d2" /><i className="gl-dust d3" />
      </div>
    </div>
  );
}
