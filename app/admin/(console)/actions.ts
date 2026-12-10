"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function approveVenue(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_venue_status", {
    p_venue: String(formData.get("id")),
    p_status: "active",
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function approveGig(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_approve_campaign", {
    p_campaign: String(formData.get("id")),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}
