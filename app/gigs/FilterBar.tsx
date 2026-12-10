"use client";

import { useRouter, useSearchParams } from "next/navigation";

export default function FilterBar({ areas, tags }: { areas: string[]; tags: string[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const tag = params.get("tag") ?? "";
  const area = params.get("area") ?? "";
  const sort = params.get("sort") ?? "match";

  function go(next: Record<string, string>) {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) (v ? q.set(k, v) : q.delete(k));
    router.push(`/gigs${q.toString() ? `?${q}` : ""}`);
  }

  return (
    <>
      <div className="gg-top">
        <div className="gg-search">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <div>
            <b>Where to eat?</b>
            <label className="gg-sel">
              <span className="sr">Area</span>
              <select value={area} onChange={(e) => go({ area: e.target.value })} aria-label="Area">
                <option value="">Any area</option>
                {areas.map((a) => (<option key={a} value={a}>{a}</option>))}
              </select>
            </label>
          </div>
        </div>
        <label className="gg-sort">
          <span className="sr">Sort</span>
          <select value={sort} onChange={(e) => go({ sort: e.target.value === "match" ? "" : e.target.value })} aria-label="Sort">
            <option value="match">Best match</option>
            <option value="new">Newest</option>
          </select>
        </label>
      </div>
      <div className="gg-tabs" role="tablist" aria-label="Type of gig">
        <button role="tab" aria-selected={!tag} className={!tag ? "on" : ""} onClick={() => go({ tag: "" })}>For you</button>
        {tags.map((t) => (
          <button key={t} role="tab" aria-selected={tag === t} className={tag === t ? "on" : ""} onClick={() => go({ tag: t })}>{t}</button>
        ))}
      </div>
    </>
  );
}
