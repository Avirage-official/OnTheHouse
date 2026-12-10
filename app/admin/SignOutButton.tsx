"use client";

import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function SignOutButton({ className = "btn alt sm", to = "/admin/login" }: { className?: string; to?: string }) {
  const router = useRouter();
  async function out() {
    await createClient().auth.signOut();
    router.push(to);
    router.refresh();
  }
  return (
    <button type="button" className={className} onClick={out}>
      Sign out
    </button>
  );
}
