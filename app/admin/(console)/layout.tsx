import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { getStaffState } from "@/lib/supabase/staff";
import NotConfigured from "../NotConfigured";
import SignOutButton from "../SignOutButton";
import AdminNav from "../AdminNav";

export const metadata: Metadata = {
  title: "Admin · OnTheHouse",
  robots: { index: false, follow: false },
};

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  if (!hasSupabaseEnv) return <NotConfigured />;

  // Every admin page passes through here: signed in, staff, and 2FA done.
  const s = await getStaffState();
  if (s.state === "signed-out") redirect("/admin/login");
  if (s.state === "not-staff" || s.state === "needs-2fa") redirect("/admin/2fa");

  return (
    <div className="adm">
      <header className="adm-bar">
        <strong className="adm-brand">OnTheHouse admin</strong>
        <span className="adm-who">
          {s.email} · {s.role === "super_admin" ? "super admin" : "reviewer"}
        </span>
        <SignOutButton />
      </header>
      <div className="adm-shell">
        <AdminNav />
        <div className="adm-content">{children}</div>
      </div>
    </div>
  );
}
