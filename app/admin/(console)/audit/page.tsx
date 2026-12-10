import { createClient } from "@/lib/supabase/server";
import { when } from "@/lib/format";

export default async function Audit() {
  const supabase = await createClient();
  const { data: events } = await supabase
    .from("audit_log")
    .select("id,actor_id,action,entity,entity_id,detail,created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  const ids = [...new Set((events ?? []).map((e) => e.actor_id).filter(Boolean))] as string[];
  const { data: actors } = ids.length
    ? await supabase.from("profiles").select("id,email").in("id", ids)
    : { data: [] as { id: string; email: string | null }[] };
  const who = (id: string | null) => actors?.find((a) => a.id === id)?.email ?? (id ? "Unknown" : "System");

  return (
    <main className="adm-main">
      <h1 className="adm-h">Audit log</h1>
      <p className="small">The last 100 actions, newest first. Nobody can edit this.</p>
      {(events ?? []).length === 0 ? (
        <p className="empty">Nothing logged yet.</p>
      ) : (
        <ul className="rows">
          {events!.map((e) => {
            const reason = (e.detail as { reason?: string } | null)?.reason;
            return (
              <li key={e.id}>
                <span>
                  <strong>{e.action.replaceAll("_", " ")}</strong> <em>{e.entity} · by {who(e.actor_id)}{reason ? ` · “${reason}”` : ""}</em>
                </span>
                <span className="small">{when(e.created_at)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
