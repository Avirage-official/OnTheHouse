"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Run an action; on failure send the person back with the message, on success with a note.
async function run(back: string, ok: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Something went wrong";
    redirect(`${back}?err=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/admin", "layout");
  redirect(`${back}?ok=${encodeURIComponent(ok)}`);
}

export async function approveVenue(formData: FormData) {
  await run("/admin/approvals", "Venue approved", async () => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_set_venue_status", {
      p_venue: s(formData, "id"),
      p_status: "active",
    });
    if (error) throw new Error(error.message);
  });
}

export async function approveGig(formData: FormData) {
  await run("/admin/approvals", "Gig approved and live", async () => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_approve_campaign", { p_campaign: s(formData, "id") });
    if (error) throw new Error(error.message);
  });
}

export async function setVenueStatus(formData: FormData) {
  const id = s(formData, "id");
  const status = s(formData, "status");
  await run(`/admin/venues/${id}`, `Venue is now ${status}`, async () => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_set_venue_status", { p_venue: id, p_status: status });
    if (error) throw new Error(error.message);
  });
}

export async function setAccountStatus(formData: FormData) {
  const id = s(formData, "id");
  const status = s(formData, "status");
  const reason = s(formData, "reason");
  await run(`/admin/accounts/${id}`, `Account ${status === "active" ? "reinstated" : status}`, async () => {
    if (status === "closed" && !reason) throw new Error("Add a reason before closing an account.");
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_set_account_status", {
      p_user: id,
      p_status: status,
      p_reason: reason || null,
      p_reset_points: formData.get("reset_points") === "on",
    });
    if (error) throw new Error(error.message);
  });
}

// Permanent. Clears personal data, deletes their videos, and retires the login.
export async function eraseAccount(formData: FormData) {
  const id = s(formData, "id");
  await run(`/admin/accounts/${id}`, "Account erased", async () => {
    if (s(formData, "confirm") !== "ERASE") throw new Error('Type ERASE to confirm.');
    const supabase = await createClient();

    // Collect their video files before the record is scrubbed.
    const { data: claims } = await supabase.from("claims").select("id").eq("creator_id", id);
    const claimIds = (claims ?? []).map((c) => c.id);
    let paths: string[] = [];
    if (claimIds.length) {
      const { data: subs } = await supabase.from("submissions").select("video_path").in("claim_id", claimIds);
      paths = (subs ?? []).map((x) => x.video_path).filter(Boolean);
    }

    // The database checks super admin, 2FA and "closed first".
    const { error } = await supabase.rpc("admin_erase_account", {
      p_user: id,
      p_reason: s(formData, "reason") || null,
    });
    if (error) throw new Error(error.message);

    const svc = createServiceClient();
    if (paths.length) await svc.storage.from("videos").remove(paths);
    const { error: delErr } = await svc.auth.admin.deleteUser(id, true);
    if (delErr) throw new Error(`Data erased, but the login could not be retired: ${delErr.message}`);
  });
}

export async function saveSettings(formData: FormData) {
  await run("/admin/settings", "Settings saved", async () => {
    const free = Number(s(formData, "free_gigs_per_month"));
    const open = Number(s(formData, "max_open_gigs"));
    if (!Number.isInteger(free) || free < 0 || free > 100) throw new Error("Free gigs must be 0 to 100.");
    if (!Number.isInteger(open) || open < 1 || open > 20) throw new Error("Open gigs must be 1 to 20.");
    const supabase = await createClient();
    const { error } = await supabase.from("app_settings").upsert([
      { key: "free_gigs_per_month", int_value: free },
      { key: "max_open_gigs", int_value: open },
    ]);
    if (error) throw new Error(error.message);
  });
}
