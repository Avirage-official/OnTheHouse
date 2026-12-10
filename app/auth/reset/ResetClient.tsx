"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import PasswordForm from "../PasswordForm";

// The link in the email brings the person here. It can arrive two ways
// (a ?code= or tokens after the #), so we handle both.
export default function ResetClient() {
  const [state, setState] = useState<"checking" | "ready" | "bad">("checking");

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const url = new URL(window.location.href);
      const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
      const code = url.searchParams.get("code");
      const access = hash.get("access_token");
      const refresh = hash.get("refresh_token");
      let ok = false;

      if (code) {
        ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
      } else if (access && refresh) {
        ok = !(await supabase.auth.setSession({ access_token: access, refresh_token: refresh })).error;
      } else {
        ok = Boolean((await supabase.auth.getSession()).data.session);
      }
      window.history.replaceState(null, "", url.pathname);
      setState(ok ? "ready" : "bad");
    })();
  }, []);

  if (state === "checking") return <p className="enter-sub">One moment…</p>;
  if (state === "bad")
    return (
      <>
        <p className="notice bad">This link has expired or was already used.</p>
        <p className="enter-sub">
          <Link href="/forgot">Get a new reset link</Link>
        </p>
      </>
    );
  return <PasswordForm after="/home" />;
}
