"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Enrol = { id: string; qr: string; secret: string };

export default function TwoFactor({ factorId }: { factorId: string | null }) {
  const router = useRouter();
  const [enrol, setEnrol] = useState<Enrol | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (factorId || started.current) return;
    started.current = true;
    (async () => {
      const supabase = createClient();
      // Clear out any half-finished setup from an earlier try.
      const { data: list } = await supabase.auth.mfa.listFactors();
      for (const f of list?.all ?? []) {
        if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `OnTheHouse ${Date.now()}`,
      });
      if (error || !data) {
        setMsg("Couldn't start 2FA setup. Refresh and try again.");
        return;
      }
      setEnrol({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, [factorId]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const id = factorId ?? enrol?.id;
    if (!id) return;
    setBusy(true);
    setMsg("");
    const { error } = await createClient().auth.mfa.challengeAndVerify({
      factorId: id,
      code: code.trim(),
    });
    if (error) {
      setBusy(false);
      setMsg("That code didn't work. Check the app and try again.");
      return;
    }
    router.push("/admin");
    router.refresh();
  }

  return (
    <form className="panel" onSubmit={onSubmit}>
      {!factorId && enrol && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrol.qr} alt="QR code to scan with your authenticator app" className="qr" />
          <p className="small">
            Can&apos;t scan? Enter this key in your app instead: <code>{enrol.secret}</code>
          </p>
        </>
      )}
      {!factorId && !enrol && !msg && <p>Getting your code ready…</p>}
      <label>
        6-digit code
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          required
        />
      </label>
      <button className="btn" type="submit" disabled={busy || (!factorId && !enrol)}>
        {busy ? "Checking…" : "Confirm"}
      </button>
      {msg && <p className="notice" role="alert">{msg}</p>}
    </form>
  );
}
