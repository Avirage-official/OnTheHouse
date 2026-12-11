"use client";

import { useEffect, useRef } from "react";

// Quiet background loop. Stays a still image for people who prefer reduced motion.
export default function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { if (reduce.matches) v.pause(); else v.play().catch(() => {}); };
    sync();
    reduce.addEventListener("change", sync);
    return () => reduce.removeEventListener("change", sync);
  }, []);
  return (
    <div className="hero-video" aria-hidden="true">
      <video ref={ref} autoPlay muted loop playsInline preload="metadata" poster="/hero/poster.jpg">
        <source src="/hero/loop.webm" type="video/webm" />
        <source src="/hero/loop.mp4" type="video/mp4" />
      </video>
    </div>
  );
}
