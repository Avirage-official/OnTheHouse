"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import ForgotForm from "../auth/ForgotForm";

type Mode = "login" | "signup" | null;

export default function House() {
  const [mode, setMode] = useState<Mode>(null);
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function toggle(next: Exclude<Mode, null>) {
    setNotice("");
    setForgot(false);
    setMode((m) => (m === next ? null : next));
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("password") ?? "");
    setNotice("");
    setBad(false);
    if (!hasSupabaseEnv) {
      setBad(true);
      return setNotice("The house isn't connected yet. Try again soon.");
    }
    setBusy(true);
    const supabase = createClient();
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) {
        setBad(true);
        return setNotice("That email and password don't match.");
      }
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
    if (error) {
      setBad(true);
      return setNotice(error.message);
    }
    if (data.session) {
      router.push("/home");
      router.refresh();
    } else {
      setNotice("Almost in! Check your email and tap the link to open the door.");
    }
  }

  return (
    <main className="enter">
      <a className="back" href="/">
        ← Back to the front page
      </a>
      <h1 className="enter-title">Which door is yours?</h1>
      <p className="enter-sub">Knock on one. Both lead somewhere good.</p>

      <div className="scene">
        <div className="sun" aria-hidden="true" />
        <div className="house">
          <svg
            className="roof"
            viewBox="0 0 600 150"
            aria-hidden="true"
            preserveAspectRatio="none"
          >
            <rect x="440" y="18" width="46" height="80" fill="#fff8e6" stroke="#2b1b12" strokeWidth="6" />
            <polygon points="6,146 300,8 594,146" fill="#e8432e" stroke="#2b1b12" strokeWidth="6" strokeLinejoin="round" />
            <circle cx="300" cy="86" r="22" fill="#ffc72c" stroke="#2b1b12" strokeWidth="6" />
          </svg>
          <div className="front">
            <div className="slot">
              <button
                type="button"
                className={`door green${mode === "login" ? " open" : ""}`}
                aria-expanded={mode === "login"}
                aria-controls="door-panel"
                onClick={() => toggle("login")}
              >
                <span className="light">Come in!</span>
                <span className="leaf">
                  <span className="knob" />
                </span>
              </button>
              <span className="plaque">Log in</span>
            </div>
            <div className="slot">
              <button
                type="button"
                className={`door red${mode === "signup" ? " open" : ""}`}
                aria-expanded={mode === "signup"}
                aria-controls="door-panel"
                onClick={() => toggle("signup")}
              >
                <span className="light">Welcome!</span>
                <span className="leaf">
                  <span className="knob" />
                </span>
              </button>
              <span className="plaque">Sign up</span>
            </div>
          </div>
        </div>
        <div className="ground" aria-hidden="true" />
      </div>

      <div id="door-panel" className="panel-wrap" aria-live="polite">
        {mode === "login" && forgot && <ForgotForm onBack={() => setForgot(false)} />}
        {mode && !(mode === "login" && forgot) && (
          <form className="panel" onSubmit={submit} key={mode}>
            {mode === "login" ? (
              <>
                <h2>Welcome back</h2>
                <label>
                  Email
                  <input type="email" name="email" autoComplete="email" required />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    name="password"
                    autoComplete="current-password"
                    required
                  />
                </label>
                <button className="btn" type="submit" disabled={busy}>
                  {busy ? "Opening…" : "Log in"}
                </button>
                <button type="button" className="linkbtn" onClick={() => setForgot(true)}>
                  Forgot password?
                </button>
              </>
            ) : (
              <>
                <h2>Join the house</h2>
                <label>
                  Your name
                  <input type="text" name="name" autoComplete="name" required />
                </label>
                <label>
                  Email
                  <input type="email" name="email" autoComplete="email" required />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    name="password"
                    autoComplete="new-password"
                    minLength={10}
                    required
                  />
                </label>
                <label>
                  Instagram or TikTok handle
                  <input type="text" name="handle" placeholder="@yourname" />
                </label>
                <label className="check">
                  <input type="checkbox" required />
                  <span>
                    I&apos;ve read how the{" "}
                    <a href="/#clock">clock</a> and <a href="/#points">points</a>{" "}
                    work.
                  </span>
                </label>
                <button className="btn" type="submit" disabled={busy}>
                  {busy ? "Building your room…" : "Create account"}
                </button>
              </>
            )}
            {notice && <p className={bad ? "notice bad" : "notice good"}>{notice}</p>}
          </form>
        )}
      </div>
    </main>
  );
}
