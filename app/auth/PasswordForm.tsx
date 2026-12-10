"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function PasswordForm({ after, label = "Set new password" }: { after: string; label?: string }) {
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    if (pw.length < 10) return setMsg("Use at least 10 characters.");
    if (pw !== pw2) return setMsg("The two passwords don't match.");
    setBusy(true);
    const { error } = await createClient().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg(error.message);
    setDone(true);
    setPw("");
    setPw2("");
    setTimeout(() => {
      router.push(after);
      router.refresh();
    }, 900);
  }

  return (
    <form className="panel" onSubmit={onSubmit}>
      <label>
        New password
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" minLength={10} required />
      </label>
      <label>
        Type it again
        <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" minLength={10} required />
      </label>
      <button className="btn" type="submit" disabled={busy || done}>
        {busy ? "Saving…" : label}
      </button>
      {msg && <p className="notice bad" role="alert">{msg}</p>}
      {done && <p className="notice good" role="status">Password updated.</p>}
    </form>
  );
}
