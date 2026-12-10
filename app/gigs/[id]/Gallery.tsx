"use client";

import { useRef, useState } from "react";

export default function Gallery({ photos }: { photos: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  if (photos.length === 0) return <div className="sh-photo"><span className="gg-ph p0" aria-hidden="true" /></div>;
  return (
    <>
      <div
        className="sh-strip"
        ref={ref}
        onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / el.clientWidth)); }}
        tabIndex={0}
        aria-label="Gig photos, swipe"
      >
        {photos.map((src, n) => (
          <div className="sh-photo" key={src}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`Photo ${n + 1} of ${photos.length}`} />
          </div>
        ))}
      </div>
      {photos.length > 1 && (
        <div className="sh-dots" aria-hidden="true">{photos.map((_, n) => (<i key={n} className={n === i ? "on" : ""} />))}</div>
      )}
    </>
  );
}
