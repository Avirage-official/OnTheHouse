import { createClient } from "@/lib/supabase/server";

// Works out where a visitor stands in the staff sign-in journey.
export async function getStaffState() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { state: "signed-out" as const };

  const email = user.email ?? "";
  const { data: profile } = await supabase
    .from("profiles")
    .select("role,status")
    .eq("id", user.id)
    .maybeSingle();

  const isStaff =
    profile?.status === "active" &&
    (profile.role === "super_admin" || profile.role === "reviewer");
  if (!isStaff) return { state: "not-staff" as const, email };

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") {
    return { state: "needs-2fa" as const, email, role: profile.role as string };
  }
  return { state: "ok" as const, email, role: profile.role as string };
}
