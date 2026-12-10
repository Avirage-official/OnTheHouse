import type { SupabaseClient } from "@supabase/supabase-js";

// Photos sit in a private bucket, so each view gets a short-lived link.
export async function avatarUrl(supabase: SupabaseClient, path: string | null | undefined) {
  if (!path) return null;
  const { data } = await supabase.storage.from("avatars").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}
