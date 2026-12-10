"use client";

import "./enter.css";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { requestPasswordReset } from "../auth/actions";

type Mode = "login" | "signup" | "forgot" | "venue";

function Leaves({ className }: { className: string }) {
  const angles = [-60, -35, -12, 12, 35, 60];
  return (
    <svg className={className} viewBox="0 0 120 200" aria-hidden="true">
      {angles.map((a, i) => (
        <ellipse
          key={a}
          cx="60"
          cy="130"
          rx="10"
          ry="62"
          transform={`rotate(${a} 60 190)`}
          fill={i % 2 ? "#2c8556" : "#1e6b43"}
        />
      ))}
      <rect x="57" y="130" width="6" height="70" fill="#1e6b43" />
    </svg>
  );
}

export default function Enter() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);

  function go(next: Mode) {
    setMsg(null);
    setMode(next);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("password") ?? "");
    setMsg(null);

    if (mode === "forgot") {
      setBusy(true);
      await requestPasswordReset(email);
      setBusy(false);
      return setMsg({ text: `If there's an account for ${email}, a reset link is on its way.`, bad: false });
    }
    if (!hasSupabaseEnv) return setMsg({ text: "The door isn't connected yet. Try again soon.", bad: true });

    setBusy(true);
    const supabase = createClient();
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) return setMsg({ text: "That email and password don't match.", bad: true });
      router.push("/home");
      router.refresh();
      return;
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: String(f.get("name") ?? "").trim(), handle: String(f.get("handle") ?? "").trim() },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/home`,
      },
    });
    setBusy(false);
    if (error) return setMsg({ text: error.message, bad: true });
    if (data.session) {
      router.push("/home");
      router.refresh();
    } else {
      setMsg({ text: "Almost in. Check your email and tap the link to open the door.", bad: false });
    }
  }

  return (
    <main className="gl">
      <div className="gl-scene" aria-hidden="true">
        <div className="gl-dome" />
        <div className="gl-door">
          <div className="gl-door-leaf" />
          <div className="gl-knob" />
        </div>
        <Leaves className="gl-leaves l1" />
        <Leaves className="gl-leaves l2" />
        <Leaves className="gl-leaves l3" />
        <div className="gl-ball pearl" />
        <div className="gl-ball sunny" />
        <div className="gl-stone s1" />
        <div className="gl-stone s2" />
        <div className="gl-stone s3" />
      </div>

      <a className="gl-back" href="/">← OnTheHouse</a>

      <div className="gl-cluster">
        <div className="gl-left">
          <section className="gl-card gl-login" aria-live="polite">
            <div className="gl-top">
              <span className="gl-brand">OnTheHouse</span>
              {mode === "signup" || mode === "forgot" ? (
                <button type="button" className="gl-link" onClick={() => go("login")}>Log in</button>
              ) : (
                <button type="button" className="gl-link" onClick={() => go("signup")}>Sign up</button>
              )}
            </div>

            {mode === "venue" ? (
              <div className="gl-venue">
                <h1 className="gl-title">Own a venue?</h1>
                <p>Venue sign-up opens with the next update. Venues can open their door, post gigs and approve videos from their own page.</p>
                <button type="button" className="gl-round" aria-label="Back to log in" onClick={() => go("login")}>←</button>
              </div>
            ) : (
              <form onSubmit={onSubmit} key={mode}>
                <h1 className="gl-title">
                  {mode === "login" ? "Log in" : mode === "signup" ? "Join the house" : "Reset password"}
                </h1>
                <div className="gl-fields">
                  {mode === "signup" && (
                    <label className="gl-field">
                      <span className="gl-ico" aria-hidden="true">A</span>
                      <input name="name" type="text" placeholder="your name" aria-label="Your name" autoComplete="name" required />
                    </label>
                  )}
                  <label className="gl-field">
                    <span className="gl-ico" aria-hidden="true">@</span>
                    <input name="email" type="email" placeholder="e-mail address" aria-label="Email address" autoComplete="email" required />
                  </label>
                  {mode !== "forgot" && (
                    <label className="gl-field">
                      <span className="gl-ico" aria-hidden="true">*</span>
                      <input
                        name="password"
                        type="password"
                        placeholder={mode === "signup" ? "password, 10+ characters" : "password"}
                        aria-label="Password"
                        autoComplete={mode === "signup" ? "new-password" : "current-password"}
                        minLength={mode === "signup" ? 10 : undefined}
                        required
                      />
                      {mode === "login" && (
                        <button type="button" className="gl-chip" onClick={() => go("forgot")}>I forgot</button>
                      )}
                    </label>
                  )}
                  {mode === "signup" && (
                    <label className="gl-field">
                      <span className="gl-ico" aria-hidden="true">#</span>
                      <input name="handle" type="text" placeholder="Instagram or TikTok, optional" aria-label="Instagram or TikTok handle" />
                    </label>
                  )}
                </div>
                {msg && (
                  <p className={`gl-msg ${msg.bad ? "bad" : "good"}`} role={msg.bad ? "alert" : "status"}>
                    {msg.text}
                  </p>
                )}
                <div className="gl-bottom">
                  <p>
                    {mode === "signup"
                      ? "Gigs have a 7 day visit window and a 14 day filming clock."
                      : mode === "forgot"
                        ? "We'll email you a link to choose a new one."
                        : "Free creators get 2 gigs a month. Your code is valid for 7 days."}
                  </p>
                  <button className="gl-round" type="submit" disabled={busy} aria-label={mode === "login" ? "Log in" : mode === "signup" ? "Create account" : "Send reset link"}>
                    {busy ? "…" : "→"}
                  </button>
                </div>
              </form>
            )}
          </section>

          <button type="button" className="gl-card gl-black" onClick={() => go("venue")}>
            <span className="gl-black-title">Own a venue?</span>
            <span className="gl-black-row">
              <span>Open your door</span>
              <span>List your place →</span>
            </span>
          </button>
        </div>

        <aside className="gl-ticket" aria-label="What a gig looks like">
          <div className="gl-ticket-l">
            <span className="gl-big">7<br /><em>days</em></span>
            <div className="gl-glow" />
            <span className="gl-small">to visit with your code</span>
            <span className="gl-mini">OnTheHouse</span>
          </div>
          <div className="gl-ticket-r">
            <span className="gl-eg">A gig looks like this<br />Example</span>
            <div className="gl-sunblob" />
            <div className="gl-lines">
              <b>Brunch for two</b>
              Film within 14 days<br />
              Venue reposts with your name<br />
              +1 point when approved
            </div>
            <button type="button" className="gl-join" onClick={() => go("signup")}>
              <span>Join in</span>
              <span className="gl-join-arrow" aria-hidden="true">→</span>
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
}
