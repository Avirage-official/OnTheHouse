import type { Metadata } from "next";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import NotConfigured from "../NotConfigured";
import LoginForm from "./LoginForm";

export const metadata: Metadata = {
  title: "Staff · OnTheHouse",
  robots: { index: false, follow: false },
};

export default function AdminLogin() {
  if (!hasSupabaseEnv) return <NotConfigured />;
  return (
    <main className="enter staff">
      <h1 className="enter-title">Staff entrance</h1>
      <p className="enter-sub">Sign in, then confirm with your authenticator app.</p>
      <LoginForm />
    </main>
  );
}
