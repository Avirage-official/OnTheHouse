"use server";

import { createServiceClient } from "@/lib/supabase/admin";
import { siteOrigin } from "@/lib/site";

// Always answers the same way, so nobody can use this to find out who has an account.
export async function requestPasswordReset(email: string): Promise<{ ok: true }> {
  const clean = String(email ?? "").trim().toLowerCase();
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
    try {
      await createServiceClient().auth.resetPasswordForEmail(clean, {
        redirectTo: `${await siteOrigin()}/auth/reset`,
      });
    } catch {
      /* same answer either way */
    }
  }
  return { ok: true };
}
