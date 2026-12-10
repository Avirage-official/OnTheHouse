import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { type Gig, lengthText, matchCount, signGigPhotos } from "@/lib/gigs";
import Scene from "../../enter/Scene";
import ApplyBar from "./ApplyBar";
import Gallery from "./Gallery";
import "../../profile/profile.css";
import "../gigs.css";
import "./sheet.css";

export const metadata: Metadata = { title: "Gig · OnTheHouse", robots: { index: false, follow: false } };

export default async function GigPage({ params }: { params: Promise<{ id: string }> }) {
  if (!hasSupabaseEnv) redirect("/enter");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");
  const { data: p } = await supabase.from("profiles").select("role,onboarded_at,interests").eq("id", user.id).maybeSingle();
  if (!p) redirect("/enter");
  if (p.role !== "creator") redirect("/home");
  if (!p.onboarded_at) redirect("/onboarding");

  const { data } = await supabase.rpc("gigs_feed", { p_id: id });
  const g = ((data ?? []) as Gig[])[0];
  if (!g) notFound();
  const urls = await signGigPhotos(supabase, [g], false);
  const photos = g.photos.map((x) => urls.get(x)).filter((x): x is string => !!x);
  const great = matchCount(g, p.interests ?? []) > 0;

  return (
    <main className="gl pf gg sheet">
      <div className="pf-fixed"><Scene door={false} /></div>
      <div className="sh-wrap">
        <div className="sh-hero">
          <Gallery photos={photos} />
          <Link href="/gigs" className="sh-round left" aria-label="Back to gigs">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
          </Link>
        </div>

        <div className="sh-body">
          <section className="sh-glass sh-head">
            <p className="sh-where">{g.venue_name}{g.area ? ` · ${g.area}` : ""}</p>
            <h1>{g.offer}</h1>
            <div className="sh-pills">
              {great && <span className="y">Great match</span>}
              <span>{g.spots_left === 1 ? "1 spot left" : `${g.spots_left} spots left`}</span>
            </div>
            {g.title && g.title !== g.offer && <p className="sh-sub">{g.title}</p>}
          </section>

          {g.creator_pays_sgd > 0 ? (
            <>
              <section className="sh-pay" aria-label="What you pay">
                <div>You pay the venue{g.normal_price_sgd ? <small>normally ${g.normal_price_sgd}</small> : null}</div>
                <b>${g.creator_pays_sgd}</b>
              </section>
              <p className="sh-fine">Paid at the venue, directly. OnTheHouse never handles payment.</p>
            </>
          ) : (
            <section className="sh-free">Free for you. The venue covers the offer.</section>
          )}

          <section className="sh-glass sh-card">
            <h2>What we&apos;d love you to film</h2>
            <p>{g.brief}</p>
            <div className="sh-chips"><span>{lengthText(g)}</span><span>Vertical</span></div>
            {g.must_include.length > 0 && (
              <>
                <h3 className="ok">Must include</h3>
                <ul className="sh-list ok">{g.must_include.map((t) => (<li key={t}>{t}</li>))}</ul>
              </>
            )}
            {g.avoid.length > 0 && (
              <>
                <h3 className="no">Please avoid</h3>
                <ul className="sh-list no">{g.avoid.map((t) => (<li key={t}>{t}</li>))}</ul>
              </>
            )}
          </section>

          <section className="sh-glass sh-card">
            <h2>About {g.venue_name}</h2>
            <ul className="sh-info">
              {g.venue_address && <li>{g.venue_address}</li>}
              {g.venue_hours && <li>{g.venue_hours}</li>}
              {g.venue_instagram && <li>@{g.venue_instagram.replace(/^@/, "")}</li>}
            </ul>
          </section>

          <p className="sh-fine">
            The venue reviews every application. When they accept, your {g.visit_window_days}-day code is issued, and you have {g.submit_window_days} days after your visit to hand in your video.
          </p>
        </div>
      </div>
      <ApplyBar gig={{ id: g.id, venue: g.venue_name, offer: g.offer, pays: g.creator_pays_sgd, status: g.my_status, spots: g.spots_left }} />
    </main>
  );
}
