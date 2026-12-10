import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import SignOutButton from "../admin/SignOutButton";
import { avatarUrl } from "@/lib/avatars";

export const metadata: Metadata = { title: "Home · OnTheHouse", robots: { index: false, follow: false } };

export default async function Home() {
  if (!hasSupabaseEnv) redirect("/enter");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");

  const { data: p } = await supabase
    .from("profiles")
    .select("role,status,full_name,closed_reason,avatar_path,onboarded_at")
    .eq("id", user.id)
    .maybeSingle();
  if (p && (p.role === "super_admin" || p.role === "reviewer")) redirect("/admin");

  if (p && p.role === "creator" && p.status === "active" && !p.onboarded_at) redirect("/onboarding");
  if (p && p.role === "creator" && p.status === "active") redirect("/profile");
  const photo = await avatarUrl(supabase, p?.avatar_path);
  const name = p?.full_name || user.email;
  return (
    <main className="enter staff">
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" style={{ width: 96, height: 120, objectFit: "cover", borderRadius: "48px 48px 14px 14px", border: "3px solid var(--ink)" }} />
      )}
      <h1 className="enter-title">Hi {name}!</h1>
      {p?.status === "active" || !p ? (
        <p className="enter-sub">You&apos;re in. Your gigs and tickets are being built, and they&apos;ll live right here.</p>
      ) : (
        <p className="notice bad">
          This account is {p.status}. If you think that&apos;s a mistake, please get in touch with us.
        </p>
      )}
      <SignOutButton to="/enter" className="btn" />
    </main>
  );
}
