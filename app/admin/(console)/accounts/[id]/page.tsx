import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { first, when } from "@/lib/format";
import Flash from "../../../Flash";
import { avatarUrl } from "@/lib/avatars";
import { adjustPoints, eraseAccount, extendDeadline, removeAvatar, resetCode, sendResetEmail, setAccountStatus } from "../../actions";

type Claim = {
  id: string; code: string; status: string; accepted_at: string; submit_deadline: string | null;
  campaigns: { title: string } | { title: string }[] | null;
};

export default async function AccountDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const { id } = await params;
  const q = await searchParams;
  const supabase = await createClient();

  const { data: p } = await supabase
    .from("profiles")
    .select("id,role,status,email,full_name,handle,points,tier,closed_reason,created_at,avatar_path,bio,instagram,tiktok,city,phone,interests,onboarded_at")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();

  const erased = p.closed_reason === "erased";
  const isStaff = p.role === "super_admin" || p.role === "reviewer";
  const isCreator = p.role === "creator";

  const { data: claimRows } = await supabase
    .from("claims")
    .select("id,code,status,accepted_at,submit_deadline,campaigns(title)")
    .eq("creator_id", id)
    .order("accepted_at", { ascending: false })
    .limit(25);
  const claims = (claimRows ?? []) as unknown as Claim[];

  const { data: points } = await supabase
    .from("point_events")
    .select("id,delta,reason,created_at")
    .eq("creator_id", id)
    .order("created_at", { ascending: false })
    .limit(15);

  const { data: venueRows } = await supabase
    .from("venue_staff")
    .select("staff_role,venues(id,name)")
    .eq("user_id", id);
  const venues = (venueRows ?? []) as unknown as { staff_role: string; venues: { id: string; name: string } | { id: string; name: string }[] | null }[];

  const photo = await avatarUrl(supabase, p.avatar_path);
  const name = erased ? "Erased account" : p.full_name || p.handle || p.email || "Account";

  return (
    <main className="adm-main">
      <p className="small"><Link href={isCreator ? "/admin/creators" : "/admin/venues"}>← Back</Link></p>
      <h1 className="adm-h">{name}</h1>
      <Flash ok={q.ok} err={q.err} />

      <div className="panel wide">
        <p>
          <span className={`pill ${p.status}`}>{erased ? "erased" : p.status}</span> · {p.role.replace("_", " ")}
          {isCreator && <> · {p.tier} tier · {p.points} points</>}
        </p>
        <p className="small">{p.email ?? "No email on file"} · joined {when(p.created_at)}</p>
        {isCreator && !erased && (
          <div className="profbox">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" />
            ) : (
              <span className="nophoto">No photo</span>
            )}
            <div>
              <p className="small">
                {p.handle || "No handle"} · {p.city || "No city"} · {p.onboarded_at ? "onboarded" : "not onboarded yet"}
              </p>
              {p.bio && <p className="small">{p.bio}</p>}
              <p className="small">
                {p.instagram ? `Instagram: ${p.instagram}` : "No Instagram"} · {p.tiktok ? `TikTok: ${p.tiktok}` : "No TikTok"}
                {p.phone ? ` · ${p.phone}` : ""}
              </p>
              {(p.interests?.length ?? 0) > 0 && <p className="small">Films: {p.interests.join(", ")}</p>}
              {photo && (
                <form action={removeAvatar} className="inline-form">
                  <input type="hidden" name="id" value={p.id} />
                  <input name="reason" placeholder="Reason" />
                  <button className="btn alt sm" type="submit">Remove photo</button>
                </form>
              )}
            </div>
          </div>
        )}
        {p.closed_reason && !erased && <p className="small"><b>Reason:</b> {p.closed_reason}</p>}
        {venues.map((v, i) => {
          const vv = first(v.venues);
          return vv ? (
            <p className="small" key={i}>
              {v.staff_role} at <Link href={`/admin/venues/${vv.id}`}>{vv.name}</Link>
            </p>
          ) : null;
        })}
      </div>

      {isStaff ? (
        <p className="small">Staff accounts are managed in the database, not here.</p>
      ) : erased ? (
        <p className="small">This account was erased. Personal data and videos are gone; the history stays.</p>
      ) : (
        <section className="adm-sec">
          <h2>Account actions</h2>
          <div className="panel wide actions">
            {p.email && (
              <form action={sendResetEmail}>
                <input type="hidden" name="id" value={p.id} />
                <button className="btn alt sm" type="submit">Send password reset email</button>
                <span className="small">They get a link and choose their own password.</span>
              </form>
            )}
            {p.status === "active" && (
              <form action={setAccountStatus}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="status" value="suspended" />
                <input name="reason" placeholder="Reason (optional)" />
                <button className="btn alt sm" type="submit">Suspend</button>
                <span className="small">Can&apos;t take gigs. Reversible.</span>
              </form>
            )}
            {p.status !== "closed" && (
              <form action={setAccountStatus}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="status" value="closed" />
                <input name="reason" placeholder="Reason (required)" required />
                <button className="btn alt sm" type="submit">Close</button>
                <span className="small">Shut, but data is kept. Can be reinstated.</span>
              </form>
            )}
            {p.status !== "active" && (
              <form action={setAccountStatus}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="status" value="active" />
                {isCreator && (
                  <label className="check">
                    <input type="checkbox" name="reset_points" /> Reset points to 0
                  </label>
                )}
                <button className="btn sm" type="submit">Reinstate</button>
              </form>
            )}
            {p.status === "closed" && (
              <form action={eraseAccount} className="danger">
                <input type="hidden" name="id" value={p.id} />
                <p className="small">
                  <b>Erase permanently.</b> Removes the name, email and videos and retires the login. The record of gigs and points stays. This can&apos;t be undone.
                </p>
                <input name="confirm" placeholder="Type ERASE to confirm" autoComplete="off" required />
                <input name="reason" placeholder="Reason, e.g. privacy request" />
                <button className="btn alt sm" type="submit">Erase account</button>
              </form>
            )}
          </div>
        </section>
      )}

      {isCreator && (
        <>
          <section className="adm-sec">
            <h2>Gigs taken</h2>
            {claims.length === 0 ? (
              <p className="empty">None yet.</p>
            ) : (
              <ul className="rows">
                {claims.map((c) => {
                  const here = `/admin/accounts/${p.id}`;
                  const canExtend = ["checked_in", "rejected", "expired_missed"].includes(c.status);
                  const canReset = c.status === "accepted";
                  return (
                    <li key={c.id} className="stack">
                      <div className="line">
                        <span>
                          <strong>{first(c.campaigns)?.title ?? "Gig"}</strong>{" "}
                          <em>accepted {when(c.accepted_at)}{c.submit_deadline ? ` · due ${when(c.submit_deadline)}` : ""}</em>
                        </span>
                        <span className="pill">{c.status.replaceAll("_", " ")}</span>
                      </div>
                      {(canExtend || canReset) && !erased && (
                        <details className="fix">
                          <summary>Fix this gig</summary>
                          {canExtend && (
                            <form action={extendDeadline}>
                              <input type="hidden" name="claim" value={c.id} />
                              <input type="hidden" name="back" value={here} />
                              <select name="days" defaultValue="3" aria-label="Days to add">
                                {[1, 2, 3, 5, 7, 14].map((d) => (<option key={d} value={d}>+{d} day{d > 1 ? "s" : ""}</option>))}
                              </select>
                              <input name="reason" placeholder="Reason" />
                              <button className="btn sm" type="submit">Extend deadline</button>
                              {c.status === "expired_missed" && <span className="small">Also reopens the account if the missed deadline closed it.</span>}
                            </form>
                          )}
                          {canReset && (
                            <form action={resetCode}>
                              <input type="hidden" name="claim" value={c.id} />
                              <input type="hidden" name="back" value={here} />
                              <span className="small">Code <code>{c.code}</code></span>
                              <input name="reason" placeholder="Reason, e.g. lost the ticket" />
                              <button className="btn alt sm" type="submit">Issue a new code</button>
                            </form>
                          )}
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="adm-sec">
            <h2>Points history</h2>
            {!erased && p.status !== "closed" && (
              <form action={adjustPoints} className="panel wide inline">
                <input type="hidden" name="creator" value={p.id} />
                <input type="hidden" name="back" value={`/admin/accounts/${p.id}`} />
                <select name="delta" defaultValue="1" aria-label="Change">
                  {[-2, -1, 1, 2].map((d) => (<option key={d} value={d}>{d > 0 ? `+${d}` : d} point{Math.abs(d) > 1 ? "s" : ""}</option>))}
                </select>
                <input name="reason" placeholder="Reason (required)" required />
                <button className="btn sm" type="submit">Adjust points</button>
              </form>
            )}
            {(points ?? []).length === 0 ? (
              <p className="empty">No points yet.</p>
            ) : (
              <ul className="rows">
                {points!.map((e) => (
                  <li key={e.id}>
                    <span>{e.reason.replace("_", " ")} <em>{when(e.created_at)}</em></span>
                    <strong>{e.delta > 0 ? `+${e.delta}` : e.delta}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
