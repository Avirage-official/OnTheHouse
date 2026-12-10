import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import SignOutButton from "../admin/SignOutButton";

export const metadata: Metadata = { title: "Home · OnTheHouse", robots: { index: false, follow: false } };

export default async function Home() {
  if (!hasSupabaseEnv) redirect("/enter");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/enter");

  const { data: p } = await supabase
    .from("profiles")
    .select("role,status,full_name,closed_reason")
    .eq("id", user.id)
    .maybeSingle();
  if (p && (p.role === "super_admin" || p.role === "reviewer")) redirect("/admin");

  const name = p?.full_name || user.email;
  return (
    <main className="enter staff">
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
