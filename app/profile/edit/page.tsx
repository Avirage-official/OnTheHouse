import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/avatars";
import EditProfile from "./EditProfile";

export const metadata: Metadata = { title: "Edit profile · OnTheHouse", robots: { index: false, follow: false } };

export default async function EditPage() {
  if (!hasSupabaseEnv) redirect("/enter");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");
  const { data: p } = await supabase
    .from("profiles")
    .select("role,handle,instagram,tiktok,bio,city,phone,interests,avatar_path,onboarded_at")
    .eq("id", user.id)
    .maybeSingle();
  if (!p || p.role !== "creator") redirect("/home");
  if (!p.onboarded_at) redirect("/onboarding");
  const photo = await avatarUrl(supabase, p.avatar_path);
  return (
    <EditProfile
      userId={user.id}
      photoUrl={photo}
      initial={{
        handle: p.handle ?? "", instagram: p.instagram ?? "", tiktok: p.tiktok ?? "", bio: p.bio ?? "",
        city: p.city ?? "", phone: p.phone ?? "", interests: p.interests ?? [], avatarPath: p.avatar_path ?? "",
      }}
    />
  );
}
