"use client";

import { useState } from "react";
import { requestPasswordReset } from "./actions";

export default function ForgotForm({ onBack }: { onBack?: () => void }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await requestPasswordReset(email);
    setBusy(false);
    setSent(true);
  }

  if (sent) {
    return (
      <div className="panel">
        <h2>Check your email</h2>
        <p className="notice good">
          If there&apos;s an account for {email}, a reset link is on its way. It can take a minute.
        </p>
        {onBack && (
          <button type="button" className="linkbtn" onClick={onBack}>
            Back to log in
          </button>
        )}
      </div>
    );
  }
  return (
    <form className="panel" onSubmit={onSubmit}>
      <h2>Reset your password</h2>
      <label>
        Email
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      </label>
      <button className="btn" type="submit" disabled={busy}>
        {busy ? "Sending…" : "Send reset link"}
      </button>
      {onBack && (
        <button type="button" className="linkbtn" onClick={onBack}>
          Back to log in
        </button>
      )}
    </form>
  );
}
