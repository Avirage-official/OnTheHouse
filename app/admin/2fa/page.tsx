import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getStaffState } from "@/lib/supabase/staff";
import NotConfigured from "../NotConfigured";
import SignOutButton from "../SignOutButton";
import TwoFactor from "./TwoFactor";

export const metadata: Metadata = {
  title: "Confirm it's you · OnTheHouse",
  robots: { index: false, follow: false },
};

export default async function TwoFactorPage() {
  if (!hasSupabaseEnv) return <NotConfigured />;

  const s = await getStaffState();
  if (s.state === "signed-out") redirect("/admin/login");
  if (s.state === "ok") redirect("/admin");

  if (s.state === "not-staff") {
    return (
      <main className="enter staff">
        <h1 className="enter-title">Not a staff account</h1>
        <p className="enter-sub">{s.email} doesn&apos;t have staff access.</p>
        <SignOutButton className="btn" />
      </main>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const verified = data?.totp?.[0];

  return (
    <main className="enter staff">
      <h1 className="enter-title">{verified ? "One more step" : "Set up 2FA"}</h1>
      <p className="enter-sub">
        {verified
          ? "Enter the 6-digit code from your authenticator app."
          : "Scan the code with an authenticator app, then enter the 6 digits it shows."}
      </p>
      <TwoFactor factorId={verified?.id ?? null} />
      <p style={{ marginTop: 24 }}>
        <SignOutButton />
      </p>
    </main>
  );
}
