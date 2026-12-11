import { createClient } from "@/lib/supabase/server";
import Flash from "../../Flash";
import { saveCreatorsSwitch, saveSettings } from "../actions";

export default async function Settings({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const q = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("app_settings").select("key,int_value");
  const get = (k: string, d: number) => data?.find((r) => r.key === k)?.int_value ?? d;

  return (
    <main className="adm-main">
      <h1 className="adm-h">Settings</h1>
      <Flash ok={q.ok} err={q.err} />
      <form className="panel wide" action={saveSettings}>
        <label>
          Free gigs per month (free creators)
          <input type="number" name="free_gigs_per_month" min={0} max={100} defaultValue={get("free_gigs_per_month", 2)} required />
        </label>
        <label>
          Gigs open at once (everyone)
          <input type="number" name="max_open_gigs" min={1} max={20} defaultValue={get("max_open_gigs", 3)} required />
        </label>
        <p className="small">Changes apply to new gigs taken from now on. Gigs already taken aren&apos;t affected.</p>
        <button className="btn" type="submit">Save</button>
      </form>
      <form className="panel wide" action={saveCreatorsSwitch}>
        <label>
          Creators tab (WIP)
          <select name="creators_directory_enabled" defaultValue={String(get("creators_directory_enabled", 0))}>
            <option value="0">Off: shows &quot;coming soon&quot;</option>
            <option value="1">On: live for paid creators</option>
          </select>
        </label>
        <p className="small">When on, paid creators can see other creators who chose to be visible. Free creators are never shown the list.</p>
        <button className="btn" type="submit">Save</button>
      </form>
    </main>
  );
}
