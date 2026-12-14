import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import TabBar from "../profile/TabBar";
import AccountMenu from "../profile/AccountMenu";
import DiscoverTabs from "./DiscoverTabs";
import "../profile/profile.css";
import "../profile/pr.css";

export const metadata: Metadata = { title: "Discover · OnTheHouse", robots: { index: false, follow: false } };

type Venue = { id: string; name: string; address: string | null; instagram: string | null; tagline: string | null; hours: string | null; open_gigs: number };
type Creator = { id: string; name: string | null; handle: string | null; city: string | null; bio: string | null; interests: string[] | null; instagram: string | null; tiktok: string | null; approved: number };

const ig = (h: string | null) => (h ? `https://instagram.com/${h.replace(/^@/, "")}` : null);
const link = (v: string | null, base: string) => (v ? (/^https?:/i.test(v) ? v : `${base}${v.replace(/^@/, "")}`) : null);

export default async function Discover() {
  if (!hasSupabaseEnv) redirect("/enter");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");
  const { data: p } = await supabase.from("profiles").select("role,tier,onboarded_at,full_name").eq("id", user.id).maybeSingle();
  if (!p) redirect("/enter");
  if (p.role !== "creator") redirect("/home");
  if (!p.onboarded_at) redirect("/onboarding");

  const [vRes, flagRes] = await Promise.all([
    supabase.rpc("venues_directory"),
    supabase.from("app_settings").select("int_value").eq("key", "creators_directory_enabled").maybeSingle(),
  ]);
  const venues = (vRes.data ?? []) as Venue[];
  const live = flagRes.data?.int_value === 1;
  const paid = p.tier === "paid";
  let creators: Creator[] = [];
  if (live && paid) {
    const { data } = await supabase.rpc("creators_directory");
    creators = (data ?? []) as Creator[];
  }

  const venuePanel = venues.length === 0 ? (
    <p className="pr-empty">Venues will be listed here as they join.</p>
  ) : (
    <div className="dc-grid">
      {venues.map((v) => (
        <article key={v.id} className="dc-card">
          <div className="pr-ph dc-ph" aria-hidden="true"><span>{v.name.charAt(0).toUpperCase()}</span></div>
          <div className="dc-b">
            <h3>{v.name}</h3>
            {v.tagline && <p>{v.tagline}</p>}
            <p className="mut">{[v.address, v.hours].filter(Boolean).join(" · ")}</p>
            <div className="dc-foot">
              <span className={`pr-st ${v.open_gigs ? "st-ok" : "st-mute"}`}>{v.open_gigs ? `${v.open_gigs} open ${v.open_gigs === 1 ? "gig" : "gigs"}` : "No open gigs"}</span>
              <span className="dc-links">
                {v.open_gigs > 0 && <Link className="pr-btn dark sm" href="/gigs">See gigs</Link>}
                {ig(v.instagram) && <a className="pr-btn sm" href={ig(v.instagram)!} target="_blank" rel="noopener noreferrer">Instagram</a>}
              </span>
            </div>
          </div>
        </article>
      ))}
    </div>
  );

  const creatorPanel = !live ? (
    <div className="dc-soon"><span className="pr-wip">WIP</span><h3>Creators is coming soon</h3><p>Soon you&apos;ll be able to meet other creators and reach out to the ones who choose to be found.</p></div>
  ) : !paid ? (
    <div className="dc-soon"><h3>Creators is for paid members</h3><p>Upgrade to meet and contact other creators.</p></div>
  ) : creators.length === 0 ? (
    <p className="pr-empty">No creators are visible yet. Creators choose whether to be found.</p>
  ) : (
    <div className="dc-grid">
      {creators.map((c) => (
        <article key={c.id} className="dc-card">
          <div className="dc-b">
            <h3>{c.name || c.handle}</h3>
            <p className="mut">{[c.handle ? `@${c.handle.replace(/^@/, "")}` : null, c.city].filter(Boolean).join(" · ")}</p>
            {c.bio && <p>{c.bio}</p>}
            <div className="pr-tags">{(c.interests ?? []).slice(0, 3).map((t) => <span key={t}>{t}</span>)}</div>
            <div className="dc-foot">
              <span className="mut">{c.approved} approved</span>
              <span className="dc-links">
                {link(c.instagram, "https://instagram.com/") && <a className="pr-btn sm" href={link(c.instagram, "https://instagram.com/")!} target="_blank" rel="noopener noreferrer">Instagram</a>}
                {link(c.tiktok, "https://tiktok.com/@") && <a className="pr-btn sm" href={link(c.tiktok, "https://tiktok.com/@")!} target="_blank" rel="noopener noreferrer">TikTok</a>}
              </span>
            </div>
          </div>
        </article>
      ))}
    </div>
  );

  return (
    <main className="pr">
      <div className="pr-wrap dc-wrap">
        <h1 className="dc-title">Discover</h1>
        <p className="dc-sub">Venues on OnTheHouse, and other creators.</p>
        <DiscoverTabs venues={venuePanel} creators={creatorPanel} venueCount={venues.length} wip={!live} />
      </div>
      <AccountMenu initial={(p.full_name || "?").trim().charAt(0).toUpperCase()} name={p.full_name ?? undefined} />
      <TabBar active="discover" />
    </main>
  );
}
