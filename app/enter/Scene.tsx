import "./enter.css";

function Leaves({ className }: { className: string }) {
  const angles = [-60, -35, -12, 12, 35, 60];
  return (
    <svg className={className} viewBox="0 0 120 200" aria-hidden="true">
      {angles.map((a, i) => (
        <ellipse
          key={a}
          cx="60"
          cy="130"
          rx="10"
          ry="62"
          transform={`rotate(${a} 60 190)`}
          fill={i % 2 ? "#2c8556" : "#1e6b43"}
        />
      ))}
      <rect x="57" y="130" width="6" height="70" fill="#1e6b43" />
    </svg>
  );
}

export default function Scene({ door = true }: { door?: boolean }) {
  return (
    <div className="gl-scene" aria-hidden="true">
        <div className="gl-dome" />
        {door && (
          <div className="gl-door">
            <div className="gl-door-leaf" />
            <div className="gl-knob" />
          </div>
        )}
        <Leaves className="gl-leaves l1" />
        <Leaves className="gl-leaves l2" />
        <Leaves className="gl-leaves l3" />
        <div className="gl-ball pearl" />
        <div className="gl-ball sunny" />
        <div className="gl-stone s1" />
        <div className="gl-stone s2" />
        <div className="gl-stone s3" />
      </div>
  );
}
