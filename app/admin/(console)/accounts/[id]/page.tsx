import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { first, when } from "@/lib/format";
import Flash from "../../../Flash";
import { eraseAccount, setAccountStatus } from "../../actions";

type Claim = {
  id: string; status: string; accepted_at: string; submit_deadline: string | null;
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
    .select("id,role,status,email,full_name,handle,points,tier,closed_reason,created_at")
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();

  const erased = p.closed_reason === "erased";
  const isStaff = p.role === "super_admin" || p.role === "reviewer";
  const isCreator = p.role === "creator";

  const { data: claimRows } = await supabase
    .from("claims")
    .select("id,status,accepted_at,submit_deadline,campaigns(title)")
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
                {claims.map((c) => (
                  <li key={c.id}>
                    <span>
                      <strong>{first(c.campaigns)?.title ?? "Gig"}</strong>{" "}
                      <em>accepted {when(c.accepted_at)}{c.submit_deadline ? ` · due ${when(c.submit_deadline)}` : ""}</em>
                    </span>
                    <span className="pill">{c.status.replace("_", " ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="adm-sec">
            <h2>Points history</h2>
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
