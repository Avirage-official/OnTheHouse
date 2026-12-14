import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { type Gig, TAGS, matchCount, signGigPhotos } from "@/lib/gigs";
import { first } from "@/lib/format";
import Scene from "../enter/Scene";
import TabBar from "../profile/TabBar";
import AccountMenu from "../profile/AccountMenu";
import FilterBar from "./FilterBar";
import GigCard from "./GigCard";
import "../profile/profile.css";
import "../profile/pr.css";
import "./gigs.css";

export const metadata: Metadata = { title: "Gigs · OnTheHouse", robots: { index: false, follow: false } };

export default async function GigsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!hasSupabaseEnv) redirect("/enter");
  const sp = await searchParams;
  const tag = first(sp.tag) ?? "";
  const area = first(sp.area) ?? "";
  const sort = first(sp.sort) ?? "match";

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");
  const { data: p } = await supabase.from("profiles").select("role,onboarded_at,interests,full_name").eq("id", user.id).maybeSingle();
  if (!p) redirect("/enter");
  if (p.role !== "creator") redirect(p.role === "super_admin" || p.role === "reviewer" ? "/admin" : "/home");
  if (!p.onboarded_at) redirect("/onboarding");

  const { data } = await supabase.rpc("gigs_feed");
  const all = ((data ?? []) as Gig[]).filter((g) => g.spots_left > 0 || g.my_status);
  const interests: string[] = p.interests ?? [];
  const areas = [...new Set(all.map((g) => g.area).filter((a): a is string => !!a))].sort();

  let gigs = all.filter((g) => (!tag || g.tags.includes(tag)) && (!area || g.area === area));
  gigs = gigs.sort((a, b) =>
    sort === "new" ? b.created_at.localeCompare(a.created_at)
      : matchCount(b, interests) - matchCount(a, interests) || b.created_at.localeCompare(a.created_at));

  const urls = await signGigPhotos(supabase, gigs, true);

  return (
    <main className="gl pf gg">
      <div className="pf-fixed"><Scene door={false} /></div>
      <div className="gg-wrap">
        <FilterBar areas={areas} tags={TAGS} />
        {gigs.length === 0 ? (
          <div className="gg-empty">
            <h2>New gigs are on the way</h2>
            <p>{all.length ? "Nothing matches these filters. Try clearing them." : "When venues post gigs, they'll show up here."}</p>
          </div>
        ) : (
          <div className="gg-grid">
            {gigs.map((g, i) => (
              <GigCard key={g.id} g={g} index={i} photo={g.photos[0] ? (urls.get(g.photos[0]) ?? null) : null} match={matchCount(g, interests) > 0} />
            ))}
          </div>
        )}
      </div>
      <AccountMenu initial={(p.full_name || "?").trim().charAt(0).toUpperCase()} name={p.full_name ?? undefined} />
      <TabBar active="gigs" />
    </main>
  );
}
