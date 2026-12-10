import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/avatars";
import { first } from "@/lib/format";
import SignOutButton from "../admin/SignOutButton";
import Scene from "../enter/Scene";
import TabBar from "./TabBar";
import "./profile.css";

export const metadata: Metadata = { title: "Profile · OnTheHouse", robots: { index: false, follow: false } };

type Gig = { title: string; venue: string };
type Claim = {
  id: string; status: string; code: string; code_expires_at: string; submit_deadline: string | null;
  accepted_at: string; campaigns: unknown;
};

function gigOf(c: Claim): Gig {
  const camp = first(c.campaigns as { title?: string; venues?: unknown } | null);
  const v = first((camp?.venues ?? null) as { name?: string } | null);
  return { title: camp?.title ?? "Your gig", venue: v?.name ?? "" };
}
const daysLeft = (iso: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)) : 0);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-SG", { timeZone: "Asia/Singapore", day: "numeric", month: "short" });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export default async function ProfilePage() {
  if (!hasSupabaseEnv) redirect("/enter");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");

  const { data: p } = await supabase
    .from("profiles")
    .select("role,status,full_name,handle,points,tier,bio,city,instagram,tiktok,interests,avatar_path,onboarded_at")
    .eq("id", user.id)
    .maybeSingle();
  if (!p) redirect("/enter");
  if (p.role !== "creator") redirect(p.role === "super_admin" || p.role === "reviewer" ? "/admin" : "/home");
  if (!p.onboarded_at) redirect("/onboarding");

  const [photo, limits, claimsRes, subsRes] = await Promise.all([
    avatarUrl(supabase, p.avatar_path),
    supabase.rpc("my_limits"),
    supabase
      .from("claims")
      .select("id,status,code,code_expires_at,submit_deadline,accepted_at,campaigns(title,venues(name))")
      .eq("creator_id", user.id)
      .order("accepted_at", { ascending: false })
      .limit(30),
    supabase
      .from("submissions")
      .select("id,status,note,submitted_at,reviewed_at,claim_id")
      .order("submitted_at", { ascending: false })
      .limit(60),
  ]);

  const claims = (claimsRes.data ?? []) as Claim[];
  const subs = subsRes.data ?? [];
  const lim = (limits.data ?? {}) as { free_gigs_per_month?: number | null; gigs_this_month?: number };
  const unlimited = p.tier === "paid" || lim.free_gigs_per_month == null;
  const left = unlimited ? null : Math.max(0, (lim.free_gigs_per_month ?? 0) - (lim.gigs_this_month ?? 0));

  const active = claims.find((c) => ["accepted", "checked_in", "rejected", "submitted"].includes(c.status));
  const approvedClaims = claims.filter((c) => c.status === "approved");
  const approved = subs.filter((s) => s.status === "approved").length;
  const waiting = subs.filter((s) => s.status === "pending").length;
  const rejectedClaimIds = new Set(claims.filter((c) => c.status === "rejected").map((c) => c.id));
  const fix = subs.find((s) => s.status === "rejected" && rejectedClaimIds.has(s.claim_id));
  const fixCount = rejectedClaimIds.size;
  const fixClaim = fix ? claims.find((c) => c.id === fix.claim_id) : null;

  const points = p.points ?? 0;
  const handle = (p.handle ?? "").replace(/^@/, "");
  const igUrl = p.instagram ? (/^https?:/i.test(p.instagram) ? p.instagram : `https://instagram.com/${p.instagram.replace(/^@/, "")}`) : null;
  const ttUrl = p.tiktok ? (/^https?:/i.test(p.tiktok) ? p.tiktok : `https://tiktok.com/@${p.tiktok.replace(/^@/, "")}`) : null;
  const interests: string[] = p.interests ?? [];

  return (
    <main className="gl pf">
      <div className="pf-fixed"><Scene door={false} /></div>

      <div className="pf-wrap">
        <section className="pf-hero" aria-label="Your photo">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="Your profile photo" />
          ) : (
            <div className="pf-nophoto" />
          )}
          <div className="pf-shade" />
          <div className="pf-name">
            <h1>{p.full_name || handle}</h1>
            <p>{handle ? `@${handle}` : ""}{handle && p.city ? " · " : ""}{p.city ?? ""}</p>
          </div>
          <Link href="/profile/edit" className="pf-gear" aria-label="Edit profile">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20l4-1 11-11-3-3L5 16z" /></svg>
          </Link>
        </section>

        <div className="pf-col">
          <section className="pf-glass pf-glance" aria-label="At a glance">
            <div><b className={points < 0 ? "bad" : "good"}>{points > 0 ? `+${points}` : points}</b><span>Points</span></div>
            <i />
            <div><b>{approved}</b><span>Approved</span></div>
            <i />
            <div><b className="hot">{left === null ? "∞" : left}</b><span>{left === null ? "Gigs, no limit" : "Gigs left"}</span></div>
          </section>

          {p.bio && <p className="pf-bio">{p.bio}</p>}
          <div className="pf-chips">
            {igUrl && <a className="pf-chip" href={igUrl} target="_blank" rel="noopener noreferrer">Instagram</a>}
            {ttUrl && <a className="pf-chip" href={ttUrl} target="_blank" rel="noopener noreferrer">TikTok</a>}
            <Link className="pf-chip" href="/profile/edit">Edit profile</Link>
          </div>
          {interests.length > 0 && (
            <div className="pf-tags" aria-label="What you film">{interests.map((t) => <span key={t}>{t}</span>)}</div>
          )}

          <section className="pf-ticket" aria-label="Your active gig">
            {active ? (
              <>
                <div className="pf-tk-top">
                  <span>Your gig</span>
                  <em>
                    {active.status === "accepted" && `Visit within ${plural(daysLeft(active.code_expires_at), "day")}`}
                    {active.status === "checked_in" && `Hand in within ${plural(daysLeft(active.submit_deadline), "day")}`}
                    {active.status === "submitted" && "With the venue"}
                    {active.status === "rejected" && `Fix by ${active.submit_deadline ? day(active.submit_deadline) : "the deadline"}`}
                  </em>
                </div>
                <h2>{gigOf(active).title}</h2>
                {gigOf(active).venue && <p>{gigOf(active).venue}</p>}
                {active.status === "accepted" && (
                  <div className="pf-code">
                    <div><small>Show this to the waiter</small><b>{active.code}</b></div>
                  </div>
                )}
                {active.status === "checked_in" && <div className="pf-note">You&apos;re checked in. Film it, then hand your video in before the deadline.</div>}
              </>
            ) : (
              <>
                <div className="pf-tk-top"><span>Your gig</span></div>
                <h2>No gig yet</h2>
                <p>Gigs will show up here once you take one.</p>
              </>
            )}
          </section>

          <section className="pf-glass pf-card" aria-label="Points">
            <div className="pf-card-h"><h2>Your points</h2></div>
            <div className="pf-track" role="img" aria-label={`${points} points. Your account closes at minus 5.`}>
              {Array.from({ length: 11 }, (_, i) => i - 5).map((v) => {
                const on = v === 0 ? true : v < 0 ? points <= v : points >= v;
                return <i key={v} className={`${v < 0 ? "neg" : v === 0 ? "zero" : "pos"} ${on ? "on" : ""}`} />;
              })}
            </div>
            <div className="pf-scale"><span>−5 closes</span><span>0</span><span>+5</span></div>
          </section>

          <section className="pf-glass pf-card" aria-label="Your videos">
            <div className="pf-card-h"><h2>Your videos</h2></div>
            <div className="pf-three">
              <div><b className="good">{approved}</b><span>Approved</span></div>
              <div><b>{waiting}</b><span>Waiting</span></div>
              <div><b className={fixCount ? "bad" : ""}>{fixCount}</b><span>Needs a fix</span></div>
            </div>
            {fix && fixClaim && (
              <div className="pf-fix">
                <b>{gigOf(fixClaim).venue || gigOf(fixClaim).title}</b>
                <p>Venue note: {fix.note || "Please film it again."}</p>
              </div>
            )}
            {approved + waiting + fixCount === 0 && <p className="pf-empty">Your first video will appear here.</p>}
          </section>

          {approvedClaims.length > 0 && (
            <section className="pf-glass pf-card" aria-label="Where you've been">
              <div className="pf-card-h"><h2>Where you&apos;ve been</h2></div>
              <ul className="pf-list">
                {approvedClaims.slice(0, 5).map((c) => (
                  <li key={c.id}>
                    <div><b>{gigOf(c).venue || gigOf(c).title}</b><span>Approved · {day(c.accepted_at)}</span></div>
                    <em>+1</em>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="pf-glass pf-card pf-menu" aria-label="Settings">
            <Link href="/profile/edit">Edit profile</Link>
            <Link href="/forgot">Change password</Link>
            <SignOutButton to="/enter" className="pf-out" />
          </section>
        </div>
      </div>
      <TabBar />
    </main>
  );
}
