import { createClient } from "@/lib/supabase/server";
import { approveGig, approveVenue } from "./actions";

type Counted = PromiseLike<{ count: number | null }>;
const n = async (q: Counted) => (await q).count ?? 0;

type PendingGig = { id: string; title: string; venues: { name: string } | { name: string }[] | null };

export default async function AdminHome() {
  const supabase = await createClient();
  const head = { count: "exact", head: true } as const;

  const [creators, venuesActive, venuesPending, gigsLive, gigsPending, videosPending] =
    await Promise.all([
      n(supabase.from("profiles").select("*", head).eq("role", "creator")),
      n(supabase.from("venues").select("*", head).eq("status", "active")),
      n(supabase.from("venues").select("*", head).eq("status", "pending")),
      n(supabase.from("campaigns").select("*", head).eq("status", "live")),
      n(supabase.from("campaigns").select("*", head).eq("status", "pending")),
      n(supabase.from("submissions").select("*", head).eq("status", "pending")),
    ]);

  const { data: pendingVenues } = await supabase
    .from("venues")
    .select("id,name,slug,created_at")
    .eq("status", "pending")
    .order("created_at")
    .limit(20);

  const { data: gigRows } = await supabase
    .from("campaigns")
    .select("id,title,venues(name)")
    .eq("status", "pending")
    .order("created_at")
    .limit(20);
  const pendingGigs = (gigRows ?? []) as unknown as PendingGig[];
  const venueName = (g: PendingGig) =>
    (Array.isArray(g.venues) ? g.venues[0]?.name : g.venues?.name) ?? "Unknown venue";

  const stats: [string, number][] = [
    ["Creators", creators],
    ["Venues live", venuesActive],
    ["Gigs live", gigsLive],
    ["Videos to review", videosPending],
  ];

  return (
    <main className="adm-main">
      <h1 className="adm-h">Overview</h1>
      <div className="stats">
        {stats.map(([label, value]) => (
          <div className="stat" key={label}>
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>

      <section className="adm-sec">
        <h2>Venues waiting for approval ({venuesPending})</h2>
        {(pendingVenues ?? []).length === 0 ? (
          <p className="empty">Nothing waiting. Nice.</p>
        ) : (
          <ul className="rows">
            {(pendingVenues ?? []).map((v) => (
              <li key={v.id}>
                <span>
                  <strong>{v.name}</strong> <em>/{v.slug}</em>
                </span>
                <form action={approveVenue}>
                  <input type="hidden" name="id" value={v.id} />
                  <button className="btn sm" type="submit">Approve</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="adm-sec">
        <h2>Gigs waiting for approval ({gigsPending})</h2>
        {pendingGigs.length === 0 ? (
          <p className="empty">Nothing waiting. Nice.</p>
        ) : (
          <ul className="rows">
            {pendingGigs.map((g) => (
              <li key={g.id}>
                <span>
                  <strong>{g.title}</strong> <em>at {venueName(g)}</em>
                </span>
                <form action={approveGig}>
                  <input type="hidden" name="id" value={g.id} />
                  <button className="btn sm" type="submit">Approve</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="small">
        Next up: add venues and gigs yourself, and review videos here.
      </p>
    </main>
  );
}
