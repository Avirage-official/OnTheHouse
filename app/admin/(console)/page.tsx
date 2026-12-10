import { createClient } from "@/lib/supabase/server";
import Link from "next/link";

type Counted = PromiseLike<{ count: number | null }>;
const n = async (q: Counted) => (await q).count ?? 0;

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
        <h2>Waiting for you</h2>
        <Link className="wait" href="/admin/approvals">
          <b>{venuesPending + gigsPending}</b> to approve
          <span>
            {venuesPending} venues · {gigsPending} gigs
          </span>
        </Link>
      </section>

      <p className="small">
        Venue sign-ups and gigs need your approval before creators can see them.
      </p>
    </main>
  );
}
