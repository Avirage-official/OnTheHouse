import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cleanQuery, when } from "@/lib/format";

export default async function Venues({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const sp = await searchParams;
  const q = cleanQuery(sp.q);
  const status = ["pending", "active", "paused", "closed"].includes(sp.status ?? "") ? sp.status! : "";

  const supabase = await createClient();
  let query = supabase
    .from("venues")
    .select("id,name,slug,status,plan,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (status) query = query.eq("status", status);
  if (q) query = query.or(`name.ilike.%${q}%,slug.ilike.%${q}%`);
  const { data } = await query;

  return (
    <main className="adm-main">
      <h1 className="adm-h">Venues</h1>
      <form className="filters" method="get">
        <input name="q" defaultValue={q} placeholder="Search venue name" />
        <select name="status" defaultValue={status}>
          <option value="">All</option>
          <option value="pending">Pending</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="closed">Closed</option>
        </select>
        <button className="btn sm" type="submit">Search</button>
      </form>
      {(data ?? []).length === 0 ? (
        <p className="empty">No venues found.</p>
      ) : (
        <ul className="rows">
          {data!.map((v) => (
            <li key={v.id}>
              <span>
                <Link href={`/admin/venues/${v.id}`}>
                  <strong>{v.name}</strong>
                </Link>{" "}
                <em>
                  {v.plan === "monthly" ? "monthly plan" : "pay per video"} · added {when(v.created_at)}
                </em>
              </span>
              <span className={`pill ${v.status}`}>{v.status}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
