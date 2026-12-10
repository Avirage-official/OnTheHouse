"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function Actions({ claim, kind }: { claim: string; kind: "withdraw" | "counter" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(fn: "withdraw_application" | "answer_counter", args: Record<string, unknown>) {
    setErr("");
    setBusy(true);
    const { error } = await createClient().rpc(fn, args);
    if (error) { setErr(error.message); setBusy(false); return; }
    router.refresh();
    setBusy(false);
  }

  return (
    <div className="mg-actions">
      {kind === "counter" ? (
        <>
          <button type="button" className="mg-btn go" disabled={busy} onClick={() => run("answer_counter", { p_claim: claim, p_accept: true })}>Accept</button>
          <button type="button" className="mg-btn" disabled={busy} onClick={() => run("answer_counter", { p_claim: claim, p_accept: false })}>No thanks</button>
        </>
      ) : (
        <button type="button" className="mg-btn" disabled={busy} onClick={() => run("withdraw_application", { p_claim: claim })}>Withdraw</button>
      )}
      {err && <p className="mg-err" role="alert">{err}</p>}
    </div>
  );
}
