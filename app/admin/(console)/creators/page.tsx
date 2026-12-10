import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cleanQuery, when } from "@/lib/format";

export default async function Creators({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const sp = await searchParams;
  const q = cleanQuery(sp.q);
  const status = ["active", "suspended", "closed"].includes(sp.status ?? "") ? sp.status! : "";

  const supabase = await createClient();
  let query = supabase
    .from("profiles")
    .select("id,email,full_name,handle,status,tier,points,created_at,closed_reason")
    .eq("role", "creator")
    .order("created_at", { ascending: false })
    .limit(100);
  if (status) query = query.eq("status", status);
  if (q) query = query.or(`email.ilike.%${q}%,full_name.ilike.%${q}%,handle.ilike.%${q}%`);
  const { data } = await query;

  return (
    <main className="adm-main">
      <h1 className="adm-h">Creators</h1>
      <form className="filters" method="get">
        <input name="q" defaultValue={q} placeholder="Search name, handle or email" />
        <select name="status" defaultValue={status}>
          <option value="">All</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="closed">Closed</option>
        </select>
        <button className="btn sm" type="submit">Search</button>
      </form>
      {(data ?? []).length === 0 ? (
        <p className="empty">No creators found.</p>
      ) : (
        <ul className="rows">
          {data!.map((p) => (
            <li key={p.id}>
              <span>
                <Link href={`/admin/accounts/${p.id}`}>
                  <strong>{p.full_name || p.handle || p.email || "Erased account"}</strong>
                </Link>{" "}
                <em>
                  {p.email ?? ""} · {p.tier} · {p.points} pts · joined {when(p.created_at)}
                </em>
              </span>
              <span className={`pill ${p.status}`}>{p.closed_reason === "erased" ? "erased" : p.status}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
