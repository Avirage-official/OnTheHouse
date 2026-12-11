"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function Visibility({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function flip() {
    const next = !on;
    setBusy(true); setErr("");
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setBusy(false); return; }
    const { error } = await supabase.from("profiles").update({ discoverable: next }).eq("id", user.id);
    if (error) setErr("Couldn't save that. Try again."); else setOn(next);
    setBusy(false);
  }

  return (
    <div className="pr-vis">
      <div>
        <b>Let paid creators find me</b>
        <p>Shows your name, photo and Instagram in the Creators list. Off by default. You can hide any time.</p>
        {err && <p className="pr-err" role="alert">{err}</p>}
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label="Let paid creators find me" className={`pr-switch${on ? " on" : ""}`} onClick={flip} disabled={busy}><i /></button>
    </div>
  );
}
