import { createClient } from "@/lib/supabase/server";
import { first } from "@/lib/format";
import Flash from "../../Flash";
import { approveGig, approveVenue } from "../actions";

type Gig = {
  id: string; title: string; offer: string; brief: string; slots_total: number;
  venues: { name: string } | { name: string }[] | null;
};

export default async function Approvals({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const q = await searchParams;
  const supabase = await createClient();
  const { data: venues } = await supabase
    .from("venues")
    .select("id,name,slug,address,instagram_handle,created_at")
    .eq("status", "pending")
    .order("created_at");
  const { data: gigRows } = await supabase
    .from("campaigns")
    .select("id,title,offer,brief,slots_total,venues(name)")
    .eq("status", "pending")
    .order("created_at");
  const gigs = (gigRows ?? []) as unknown as Gig[];

  return (
    <main className="adm-main">
      <h1 className="adm-h">Approvals</h1>
      <Flash ok={q.ok} err={q.err} />

      <section className="adm-sec">
        <h2>Venues ({venues?.length ?? 0})</h2>
        {(venues ?? []).length === 0 ? (
          <p className="empty">Nothing waiting. Nice.</p>
        ) : (
          <ul className="cards">
            {venues!.map((v) => (
              <li key={v.id}>
                <div>
                  <strong>{v.name}</strong>
                  <p className="small">
                    {v.address || "No address"} · {v.instagram_handle ? `@${v.instagram_handle.replace(/^@/, "")}` : "No Instagram"}
                  </p>
                </div>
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
        <h2>Gigs ({gigs.length})</h2>
        {gigs.length === 0 ? (
          <p className="empty">Nothing waiting. Nice.</p>
        ) : (
          <ul className="cards">
            {gigs.map((g) => (
              <li key={g.id}>
                <div>
                  <strong>{g.title}</strong> <em>at {first(g.venues)?.name ?? "Unknown venue"} · {g.slots_total} slots</em>
                  <p className="small"><b>Offer:</b> {g.offer}</p>
                  <p className="small"><b>Brief:</b> {g.brief}</p>
                </div>
                <form action={approveGig}>
                  <input type="hidden" name="id" value={g.id} />
                  <button className="btn sm" type="submit">Approve</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
