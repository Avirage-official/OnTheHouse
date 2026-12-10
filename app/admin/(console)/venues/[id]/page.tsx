import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { first, when } from "@/lib/format";
import Flash from "../../../Flash";
import { setGigStatus, setVenueStatus } from "../../actions";

type Staff = { staff_role: string; profiles: { id: string; email: string | null; full_name: string | null; status: string } | { id: string; email: string | null; full_name: string | null; status: string }[] | null };

export default async function VenueDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const { id } = await params;
  const q = await searchParams;
  const supabase = await createClient();

  const { data: venue } = await supabase
    .from("venues")
    .select("id,name,slug,address,instagram_handle,status,plan,created_at")
    .eq("id", id)
    .maybeSingle();
  if (!venue) notFound();

  const { data: staffRows } = await supabase
    .from("venue_staff")
    .select("staff_role,profiles(id,email,full_name,status)")
    .eq("venue_id", id);
  const staff = (staffRows ?? []) as unknown as Staff[];

  const { data: gigs } = await supabase
    .from("campaigns")
    .select("id,title,status,slots_total,created_at")
    .eq("venue_id", id)
    .order("created_at", { ascending: false });

  const actions: [string, string][] =
    venue.status === "pending"
      ? [["active", "Approve"], ["closed", "Reject and close"]]
      : venue.status === "active"
        ? [["paused", "Pause"], ["closed", "Close"]]
        : venue.status === "paused"
          ? [["active", "Reopen"], ["closed", "Close"]]
          : [["active", "Reopen"]];

  return (
    <main className="adm-main">
      <p className="small"><Link href="/admin/venues">← Venues</Link></p>
      <h1 className="adm-h">{venue.name}</h1>
      <Flash ok={q.ok} err={q.err} />

      <div className="panel wide">
        <p>
          <span className={`pill ${venue.status}`}>{venue.status}</span> · {venue.plan === "monthly" ? "monthly plan" : "pay per video"} · added {when(venue.created_at)}
        </p>
        <p className="small">{venue.address || "No address"} · {venue.instagram_handle ? `@${venue.instagram_handle.replace(/^@/, "")}` : "No Instagram"}</p>
        <div className="btnrow">
          {actions.map(([status, label]) => (
            <form action={setVenueStatus} key={status}>
              <input type="hidden" name="id" value={venue.id} />
              <input type="hidden" name="status" value={status} />
              <button className={status === "closed" ? "btn alt sm" : "btn sm"} type="submit">{label}</button>
            </form>
          ))}
        </div>
        <p className="small">Paused or closed venues and their gigs are hidden from creators.</p>
      </div>

      <section className="adm-sec">
        <h2>People at this venue</h2>
        {staff.length === 0 ? (
          <p className="empty">No staff linked.</p>
        ) : (
          <ul className="rows">
            {staff.map((s, i) => {
              const p = first(s.profiles);
              return (
                <li key={p?.id ?? i}>
                  <span>
                    {p ? <Link href={`/admin/accounts/${p.id}`}><strong>{p.full_name || p.email || "Erased account"}</strong></Link> : "Unknown"}{" "}
                    <em>{s.staff_role}{p?.email ? ` · ${p.email}` : ""}</em>
                  </span>
                  {p && <span className={`pill ${p.status}`}>{p.status}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="adm-sec">
        <h2>Gigs</h2>
        {(gigs ?? []).length === 0 ? (
          <p className="empty">No gigs yet.</p>
        ) : (
          <ul className="rows">
            {gigs!.map((g) => (
              <li key={g.id}>
                <span><strong>{g.title}</strong> <em>{g.slots_total} slots · {when(g.created_at)}</em></span>
                <span className="btnrow tight">
                  <span className={`pill ${g.status}`}>{g.status}</span>
                  {(g.status === "live" ? [["paused", "Pause"], ["closed", "Close"]] : g.status === "paused" ? [["live", "Resume"], ["closed", "Close"]] : []).map(([st, label]) => (
                    <form action={setGigStatus} key={st}>
                      <input type="hidden" name="id" value={g.id} />
                      <input type="hidden" name="status" value={st} />
                      <input type="hidden" name="back" value={`/admin/venues/${venue.id}`} />
                      <button className={st === "closed" ? "btn alt sm" : "btn sm"} type="submit">{label}</button>
                    </form>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
