import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { first } from "@/lib/format";
import Scene from "../enter/Scene";
import TabBar from "../profile/TabBar";
import Actions from "./Actions";
import "../profile/profile.css";
import "../gigs/gigs.css";
import "./my-gigs.css";

export const metadata: Metadata = { title: "My gigs · OnTheHouse", robots: { index: false, follow: false } };

type Claim = {
  id: string; status: string; code: string | null; code_expires_at: string | null; submit_deadline: string | null;
  applied_at: string | null; application_expires_at: string | null; request_note: string | null; extra_offer_sgd: number | null;
  venue_note: string | null; counter_pays_sgd: number | null; final_creator_pays_sgd: number | null; accepted_at: string;
  campaign_id: string; campaigns: unknown;
};
const ONGOING = ["accepted", "checked_in", "submitted", "rejected"];
const PAST: Record<string, string> = {
  approved: "Approved", declined: "Declined", withdrawn: "Withdrawn", expired_application: "No reply in time",
  expired_unused: "Code expired", expired_missed: "Deadline missed", cancelled: "Cancelled",
};

const gigOf = (c: Claim) => {
  const camp = first(c.campaigns as { title?: string; offer?: string; venues?: unknown } | null);
  const v = first((camp?.venues ?? null) as { name?: string } | null);
  return { offer: camp?.offer ?? camp?.title ?? "Your gig", venue: v?.name ?? "" };
};
const days = (iso: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)) : 0);
const hours = (iso: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 3600000)) : 0);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-SG", { timeZone: "Asia/Singapore", day: "numeric", month: "short" });

export default async function MyGigs() {
  if (!hasSupabaseEnv) redirect("/enter");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");
  const { data: p } = await supabase.from("profiles").select("role,onboarded_at").eq("id", user.id).maybeSingle();
  if (!p) redirect("/enter");
  if (p.role !== "creator") redirect("/home");
  if (!p.onboarded_at) redirect("/onboarding");

  const { data } = await supabase
    .from("claims")
    .select("id,status,code,code_expires_at,submit_deadline,applied_at,application_expires_at,request_note,extra_offer_sgd,venue_note,counter_pays_sgd,final_creator_pays_sgd,accepted_at,campaign_id,campaigns(title,offer,venues(name))")
    .eq("creator_id", user.id)
    .order("applied_at", { ascending: false, nullsFirst: false })
    .limit(60);
  const claims = (data ?? []) as Claim[];
  const counters = claims.filter((c) => c.status === "countered");
  const waiting = claims.filter((c) => c.status === "applied");
  const ongoing = claims.filter((c) => ONGOING.includes(c.status));
  const past = claims.filter((c) => PAST[c.status]);

  return (
    <main className="gl pf gg">
      <div className="pf-fixed"><Scene door={false} /></div>
      <div className="gg-wrap mg">
        <h1 className="mg-title">My gigs</h1>

        {claims.length === 0 && (
          <div className="gg-empty">
            <h2>No gigs yet</h2>
            <p>Find one you like and send an application.</p>
            <Link href="/gigs" className="mg-btn go solo">Browse gigs</Link>
          </div>
        )}

        {counters.map((c) => {
          const g = gigOf(c);
          return (
            <section key={c.id} className="mg-card hot" aria-label="The venue changed the terms">
              <span className="mg-pill y">The venue changed the terms</span>
              <h2>{g.offer}</h2><p className="mut">{g.venue}</p>
              <div className="mg-terms"><span>You pay the venue</span><b>${c.counter_pays_sgd ?? 0}{c.final_creator_pays_sgd != null ? `, was $${c.final_creator_pays_sgd}` : ""}</b></div>
              {c.venue_note && <p className="mg-quote">Venue note: “{c.venue_note}”</p>}
              <p className="mut small">Reply within {plural(hours(c.application_expires_at), "hour")}. Payment is made at the venue.</p>
              <Actions claim={c.id} kind="counter" />
            </section>
          );
        })}

        {ongoing.map((c) => {
          const g = gigOf(c);
          const pays = c.final_creator_pays_sgd ?? 0;
          return (
            <section key={c.id} className="mg-ticket" aria-label="Your gig">
              <div className="mg-tk-top">
                <span>{c.status === "accepted" ? "Accepted" : c.status === "checked_in" ? "Checked in" : c.status === "submitted" ? "With the venue" : "Needs a fix"}</span>
                <em>
                  {c.status === "accepted" && `Visit within ${plural(days(c.code_expires_at), "day")}`}
                  {c.status === "checked_in" && `Hand in within ${plural(days(c.submit_deadline), "day")}`}
                  {c.status === "submitted" && "Waiting for review"}
                  {c.status === "rejected" && `Fix by ${c.submit_deadline ? day(c.submit_deadline) : "the deadline"}`}
                </em>
              </div>
              <h2>{g.offer}</h2>
              {g.venue && <p>{g.venue}</p>}
              {pays > 0 && <p className="pay">You pay the venue ${pays} at the visit.</p>}
              {c.status === "accepted" && c.code && (
                <div className="mg-code"><small>Show this to the waiter</small><b>{c.code}</b></div>
              )}
            </section>
          );
        })}

        {waiting.map((c) => {
          const g = gigOf(c);
          return (
            <section key={c.id} className="mg-card" aria-label="Waiting for the venue">
              <div className="mg-row"><span className="mg-pill">Waiting for the venue</span><span className="mut small">{hours(c.application_expires_at)}h left</span></div>
              <h2>{g.offer}</h2><p className="mut">{g.venue}</p>
              {c.request_note && <p className="mg-quote">You asked: “{c.request_note}”{c.extra_offer_sgd ? ` · you offered $${c.extra_offer_sgd}` : ""}</p>}
              <Actions claim={c.id} kind="withdraw" />
            </section>
          );
        })}

        {past.length > 0 && (
          <section className="mg-card" aria-label="Past gigs">
            <h2 className="mg-h">Past</h2>
            <ul className="mg-past">
              {past.map((c) => (
                <li key={c.id}>
                  <div><b>{gigOf(c).venue || gigOf(c).offer}</b>{c.venue_note && c.status === "declined" ? <span>“{c.venue_note}”</span> : null}</div>
                  <em className={c.status === "approved" ? "ok" : ""}>{PAST[c.status]}</em>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <TabBar active="my-gigs" />
    </main>
  );
}
