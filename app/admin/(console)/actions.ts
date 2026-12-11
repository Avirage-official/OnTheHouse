"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { getStaffState } from "@/lib/supabase/staff";
import { siteOrigin } from "@/lib/site";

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

export async function saveCreatorsSwitch(formData: FormData) {
  await run("/admin/settings", "Creators tab updated", async () => {
    const on = s(formData, "creators_directory_enabled") === "1";
    const supabase = await createClient();
    const { error } = await supabase.from("app_settings").upsert({ key: "creators_directory_enabled", int_value: on ? 1 : 0 });
    if (error) throw new Error(error.message);
  });
}

// ---- Support fixes ----

const back = (f: FormData, fallback: string) => {
  const b = s(f, "back");
  return b.startsWith("/admin/") ? b : fallback;
};

export async function extendDeadline(formData: FormData) {
  await run(back(formData, "/admin/creators"), "Deadline extended", async () => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_extend_deadline", {
      p_claim: s(formData, "claim"),
      p_days: Number(s(formData, "days")),
      p_reason: s(formData, "reason") || null,
    });
    if (error) throw new Error(error.message);
  });
}

export async function resetCode(formData: FormData) {
  await run(back(formData, "/admin/creators"), "Code reset. The creator sees the new code.", async () => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_reset_code", {
      p_claim: s(formData, "claim"),
      p_reason: s(formData, "reason") || null,
    });
    if (error) throw new Error(error.message);
  });
}

export async function adjustPoints(formData: FormData) {
  await run(back(formData, "/admin/creators"), "Points adjusted", async () => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_adjust_points", {
      p_creator: s(formData, "creator"),
      p_delta: Number(s(formData, "delta")),
      p_reason: s(formData, "reason"),
    });
    if (error) throw new Error(error.message);
  });
}

export async function setGigStatus(formData: FormData) {
  const status = s(formData, "status");
  await run(back(formData, "/admin/venues"), `Gig ${status === "live" ? "resumed" : status}`, async () => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_set_campaign_status", {
      p_campaign: s(formData, "id"),
      p_status: status,
    });
    if (error) throw new Error(error.message);
  });
}

// Emails the person a reset link. You never see or set their password.
export async function sendResetEmail(formData: FormData) {
  const id = s(formData, "id");
  await run(`/admin/accounts/${id}`, "Reset email sent", async () => {
    const st = await getStaffState();
    if (st.state !== "ok" || st.role !== "super_admin") throw new Error("Not allowed");
    const supabase = await createClient();
    const { data: p } = await supabase.from("profiles").select("email,role").eq("id", id).maybeSingle();
    if (!p?.email) throw new Error("This account has no email on file.");
    if (p.role === "super_admin" || p.role === "reviewer") throw new Error("Staff reset their own passwords.");
    const svc = createServiceClient();
    const { error } = await svc.auth.resetPasswordForEmail(p.email, {
      redirectTo: `${await siteOrigin()}/auth/reset`,
    });
    if (error) throw new Error(error.message);
    await svc.from("audit_log").insert({ action: "reset_email_sent", entity: "profile", entity_id: id });
  });
}

// Removes an unsuitable profile photo. The creator must add a new one to take more gigs.
export async function removeAvatar(formData: FormData) {
  const id = s(formData, "id");
  await run(`/admin/accounts/${id}`, "Photo removed", async () => {
    const supabase = await createClient();
    const { data: path, error } = await supabase.rpc("admin_remove_avatar", {
      p_user: id,
      p_reason: s(formData, "reason") || null,
    });
    if (error) throw new Error(error.message);
    if (path) await createServiceClient().storage.from("avatars").remove([String(path)]);
  });
}
