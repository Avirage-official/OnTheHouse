import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/avatars";
import Onboarding from "./Onboarding";

export const metadata: Metadata = { title: "Set up your profile · OnTheHouse", robots: { index: false, follow: false } };

export default async function OnboardingPage() {
  if (!hasSupabaseEnv) redirect("/enter");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");

  const { data: p } = await supabase
    .from("profiles")
    .select("role,status,full_name,handle,instagram,tiktok,bio,city,phone,interests,avatar_path,terms_version,onboarded_at")
    .eq("id", user.id)
    .maybeSingle();
  if (!p || p.role !== "creator" || p.onboarded_at) redirect("/home");

  const { data: terms } = await supabase
    .from("legal_documents")
    .select("version,title,body")
    .eq("kind", "creator")
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  const photo = await avatarUrl(supabase, p.avatar_path);
  const hasProfile = Boolean(p.avatar_path && p.handle?.trim() && (p.instagram?.trim() || p.tiktok?.trim()));
  const start = !p.terms_version ? 1 : !hasProfile ? 2 : (p.interests?.length ?? 0) === 0 ? 3 : 4;

  return (
    <Onboarding
      userId={user.id}
      start={start}
      terms={terms ?? { version: 0, title: "Creator terms", body: "" }}
      termsAccepted={Boolean(p.terms_version)}
      photoUrl={photo}
      initial={{
        handle: p.handle ?? "",
        instagram: p.instagram ?? "",
        tiktok: p.tiktok ?? "",
        bio: p.bio ?? "",
        city: p.city ?? "Singapore",
        phone: p.phone ?? "",
        interests: p.interests ?? [],
        avatarPath: p.avatar_path ?? "",
      }}
      name={p.full_name ?? ""}
    />
  );
}
