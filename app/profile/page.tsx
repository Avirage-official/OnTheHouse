import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/avatars";
import { first } from "@/lib/format";
import SignOutButton from "../admin/SignOutButton";
import TabBar from "./TabBar";
import ProfileTabs from "./ProfileTabs";
import "./profile.css";
import "./pr.css";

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

  const initial = (p.full_name || handle || "?").trim().charAt(0).toUpperCase();
  const videoRows = [
    ...approvedClaims.map((c) => ({ id: c.id, venue: gigOf(c).venue || gigOf(c).title, sub: `Approved · ${day(c.accepted_at)}`, kind: "ok" as const, label: "Approved" })),
    ...(fix && fixClaim ? [{ id: fix.id, venue: gigOf(fixClaim).venue || gigOf(fixClaim).title, sub: fix.note || "Please film it again.", kind: "bad" as const, label: "Needs a fix" }] : []),
    ...(waiting > 0 ? [{ id: "waiting", venue: `${plural(waiting, "video")} with the venue`, sub: "Waiting for review", kind: "wait" as const, label: "Waiting" }] : []),
  ];
  const [latest, ...rest] = videoRows;
  const total = approved + waiting + fixCount;

  const videos = total === 0 ? (
    <p className="pr-empty">Your first video will appear here once you hand one in.</p>
  ) : (
    <div className="pr-videos">
      {latest && (
        <article className="pr-feat">
          <div className="pr-ph" aria-hidden="true"><span>{initial}</span></div>
          <div className="pr-feat-b">
            <div><small>Latest</small><h3>{latest.venue}</h3><p>{latest.sub}</p></div>
            <div className="pr-right"><span className={`pr-st st-${latest.kind}`}>{latest.label}</span>{latest.kind === "ok" && <b>+1 point</b>}</div>
          </div>
        </article>
      )}
      <div className="pr-rows">
        {rest.map((r) => (
          <article key={r.id} className="pr-row">
            <div className="pr-ph sm" aria-hidden="true" />
            <div><h3>{r.venue}</h3><p>{r.sub}</p><span className={`pr-st st-${r.kind}`}>{r.label}</span></div>
          </article>
        ))}
      </div>
    </div>
  );

  const gigPanel = active ? (
    <section className="pr-ticket" aria-label="Your active gig">
      <div className="pr-tk-top">
        <span>Your gig</span>
        <em>
          {active.status === "accepted" && `Visit within ${plural(daysLeft(active.code_expires_at), "day")}`}
          {active.status === "checked_in" && `Hand in within ${plural(daysLeft(active.submit_deadline), "day")}`}
          {active.status === "submitted" && "With the venue"}
          {active.status === "rejected" && `Fix by ${active.submit_deadline ? day(active.submit_deadline) : "the deadline"}`}
        </em>
      </div>
      <h3>{gigOf(active).title}</h3>
      {gigOf(active).venue && <p>{gigOf(active).venue}</p>}
      {active.status === "accepted" && active.code && (
        <div className="pr-code"><small>Show this to the waiter</small><b>{active.code}</b></div>
      )}
      {active.status === "checked_in" && <p className="pr-hint">You&apos;re checked in. Film it, then hand your video in before the deadline.</p>}
    </section>
  ) : (
    <p className="pr-empty">No active gig. <Link href="/gigs">Browse gigs</Link></p>
  );

  const pointsPanel = (
    <section aria-label="Points" className="pr-points">
      <div className="pr-track" role="img" aria-label={`${points} points. Your account closes at minus 5.`}>
        <div className="neg"><i style={{ width: `${Math.min(5, Math.max(0, -points)) * 20}%` }} /></div>
        <div className="pos"><i style={{ width: `${Math.min(20, Math.max(0, points)) * 5}%` }} /></div>
      </div>
      <div className="pr-scale"><span>−5 closes</span><span>0</span><span>{points > 20 ? "+20 and climbing" : "+20"}</span></div>
      <p className="pr-hint">Approved videos earn a point. A rejected video costs one. At −5 your account is reviewed and may be closed.</p>
    </section>
  );

  const aboutPanel = (
    <section className="pr-about" aria-label="About you">
      {p.bio ? <p>{p.bio}</p> : <p className="pr-empty">Add a short bio so venues know your style.</p>}
      {interests.length > 0 && <div className="pr-tags" aria-label="What you film">{interests.map((t) => <span key={t}>{t}</span>)}</div>}
      <div className="pr-menu"><Link href="/forgot">Change password</Link><SignOutButton to="/enter" className="pr-out" /></div>
    </section>
  );

  return (
    <main className="pr">
      <div className="pr-cover" aria-hidden="true"><i /><u /></div>
      <div className="pr-wrap">
        <header className="pr-head">
          <div className="pr-photo">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="Your profile photo" />
            ) : (
              <span aria-hidden="true">{initial}</span>
            )}
          </div>
          <div className="pr-id">
            <h1>{p.full_name || handle}</h1>
            <p className="pr-sub">{handle ? `@${handle}` : ""}{handle && p.city ? " · " : ""}{p.city ?? ""}</p>
            {p.bio && <p className="pr-bio">{p.bio}</p>}
            <div className="pr-btns">
              <Link href="/profile/edit" className="pr-btn dark">Edit profile</Link>
              {igUrl && <a className="pr-btn" href={igUrl} target="_blank" rel="noopener noreferrer">Instagram</a>}
              {ttUrl && <a className="pr-btn" href={ttUrl} target="_blank" rel="noopener noreferrer">TikTok</a>}
            </div>
          </div>
          <dl className="pr-stats" aria-label="At a glance">
            <div><dt>Points</dt><dd className={points < 0 ? "bad" : "good"}>{points > 0 ? `+${points}` : points}</dd></div>
            <div><dt>Approved</dt><dd>{approved}</dd></div>
            <div><dt>{left === null ? "Gigs" : "Gigs left"}</dt><dd>{left === null ? "∞" : left}</dd></div>
          </dl>
        </header>
        <ProfileTabs videoCount={total} videos={videos} gig={gigPanel} points={pointsPanel} about={aboutPanel} />
      </div>
      <TabBar />
    </main>
  );
}
