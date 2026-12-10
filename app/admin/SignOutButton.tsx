"use client";

import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function SignOutButton({ className = "btn alt sm" }: { className?: string }) {
  const router = useRouter();
  async function out() {
    await createClient().auth.signOut();
    router.push("/admin/login");
    router.refresh();
  }
  return (
    <button type="button" className={className} onClick={out}>
      Sign out
    </button>
  );
}
