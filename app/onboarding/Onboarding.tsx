"use client";

import "../enter/enter.css";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Scene from "../enter/Scene";

type Initial = {
  handle: string; instagram: string; tiktok: string; bio: string; city: string;
  phone: string; interests: string[]; avatarPath: string;
};
type Props = {
  userId: string; start: number; name: string; photoUrl: string | null;
  terms: { version: number; title: string; body: string }; termsAccepted: boolean; initial: Initial;
};

const TAGS = ["Food", "Cafés", "Brunch", "Desserts", "Bars and nightlife", "Fine dining", "Street food", "Travel and stays", "Lifestyle", "Wellness"];
const IMAGES = ["", "step-1-welcome", "step-2-profile", "step-3-style", "step-4-first-gig"];

// Crop to a centred square and shrink, so uploads stay small and fast.
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const size = Math.min(800, side);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  canvas.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not read that image"))), "image/jpeg", 0.85));
}

export default function Onboarding(props: Props) {
  const router = useRouter();
  const [step, setStep] = useState(props.start);
  const [agreed, setAgreed] = useState(props.termsAccepted);
  const [f, setF] = useState(props.initial);
  const [photo, setPhoto] = useState<string | null>(props.photoUrl);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof Initial) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr("");
    if (!file.type.startsWith("image/")) return setErr("Choose an image file.");
    setBusy(true);
    try {
      const blob = await shrink(file);
      const path = `${props.userId}/avatar.jpg`;
      const { error } = await createClient().storage.from("avatars").upload(path, blob, { upsert: true, contentType: "image/jpeg" });
      if (error) throw new Error(error.message);
      setF((v) => ({ ...v, avatarPath: path }));
      setPhoto(URL.createObjectURL(blob));
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Couldn't upload that photo.");
    }
    setBusy(false);
  }

  async function next() {
    setErr("");
    const supabase = createClient();
    setBusy(true);
    try {
      if (step === 1) {
        if (!agreed) throw new Error("Tick the box to agree to the terms.");
        const { error } = await supabase.rpc("accept_terms", { p_kind: "creator" });
        if (error) throw new Error(error.message);
      } else if (step === 2) {
        if (!f.avatarPath) throw new Error("Add a profile photo. Venues like to know who's coming.");
        if (!f.handle.trim()) throw new Error("Add your handle.");
        if (!f.instagram.trim() && !f.tiktok.trim()) throw new Error("Add your Instagram or TikTok.");
        const { error } = await supabase.from("profiles").update({
          handle: f.handle.trim(), instagram: f.instagram.trim() || null, tiktok: f.tiktok.trim() || null,
          bio: f.bio.trim() || null, city: f.city.trim() || null, phone: f.phone.trim() || null,
          avatar_path: f.avatarPath,
        }).eq("id", props.userId);
        if (error) throw new Error(error.message);
      } else if (step === 3) {
        if (f.interests.length === 0) throw new Error("Pick at least one.");
        const { error } = await supabase.from("profiles").update({ interests: f.interests }).eq("id", props.userId);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await supabase.rpc("finish_onboarding");
        if (error) throw new Error(error.message);
        router.push("/home");
        router.refresh();
        return;
      }
      setStep(step + 1);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  }

  const toggle = (t: string) =>
    setF((v) => ({
      ...v,
      interests: v.interests.includes(t) ? v.interests.filter((x) => x !== t) : v.interests.length < 8 ? [...v.interests, t] : v.interests,
    }));

  return (
    <main className="gl">
      <Scene door={false} />
      {IMAGES[step] && <div key={step} className="gl-bg" style={{ backgroundImage: `url(/onboarding/${IMAGES[step]}.jpg)` }} aria-hidden="true" />}

      <div className="gl-cluster ob">
        <section className="gl-card ob-card" aria-live="polite">
          <div className="gl-top">
            <span className="gl-brand">OnTheHouse</span>
            <span className="ob-dots" role="img" aria-label={`Step ${step} of 4`}>
              {[1, 2, 3, 4].map((n) => (<i key={n} className={n === step ? "on" : n < step ? "done" : ""} />))}
            </span>
          </div>

          {step === 1 && (
            <>
              <h1 className="gl-title">Welcome{props.name ? `, ${props.name.split(" ")[0]}` : ""}</h1>
              <ul className="ob-clock">
                <li><b>7 days</b>to visit once you take a gig</li>
                <li><b>14 days</b>to film and hand in your video</li>
                <li><b>+1 / −1</b>points for approved or rejected</li>
              </ul>
              <div className="ob-terms" tabIndex={0} aria-label="Creator terms">{props.terms.body || "Terms will appear here."}</div>
              <label className="ob-check">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span>I&apos;ve read and agree to the terms{props.terms.version ? ` (version ${props.terms.version})` : ""}.</span>
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <h1 className="gl-title">Your profile</h1>
              <div className="ob-photo">
                <button type="button" className="ob-avatar" onClick={() => fileRef.current?.click()} aria-label="Choose a profile photo">
                  {photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={photo} alt="Your profile photo" /> : <span>Add photo</span>}
                </button>
                <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPick} />
                <p>A clear photo of your face. Venues see it so staff know who&apos;s coming. Required.</p>
              </div>
              <div className="gl-fields">
                <label className="gl-field"><span className="gl-ico" aria-hidden="true">@</span><input value={f.handle} onChange={set("handle")} placeholder="your handle" aria-label="Handle" autoComplete="nickname" /></label>
                <label className="gl-field"><span className="gl-ico" aria-hidden="true">Ig</span><input value={f.instagram} onChange={set("instagram")} placeholder="Instagram link or @name" aria-label="Instagram" /></label>
                <label className="gl-field"><span className="gl-ico" aria-hidden="true">Tk</span><input value={f.tiktok} onChange={set("tiktok")} placeholder="TikTok link or @name" aria-label="TikTok" /></label>
                <label className="gl-field tall"><textarea value={f.bio} onChange={set("bio")} maxLength={160} rows={2} placeholder="A short bio, 160 characters" aria-label="Bio" /></label>
                <label className="gl-field"><span className="gl-ico" aria-hidden="true">#</span><input value={f.city} onChange={set("city")} placeholder="city" aria-label="City" autoComplete="address-level2" /></label>
                <label className="gl-field"><span className="gl-ico" aria-hidden="true">+</span><input value={f.phone} onChange={set("phone")} placeholder="phone, optional" aria-label="Phone, optional" type="tel" autoComplete="tel" /></label>
              </div>
              <p className="ob-note">Instagram or TikTok is needed. Your email and phone are never shown to venues.</p>
            </>
          )}

          {step === 3 && (
            <>
              <h1 className="gl-title">What do you film?</h1>
              <p className="ob-note">Pick up to 8. We show you the best matching gigs first.</p>
              <div className="ob-chips">
                {TAGS.map((t) => (
                  <button key={t} type="button" className={f.interests.includes(t) ? "on" : ""} aria-pressed={f.interests.includes(t)} onClick={() => toggle(t)}>{t}</button>
                ))}
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <h1 className="gl-title">You&apos;re in</h1>
              <div className="ob-summary">
                <span className="ob-avatar small">{photo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={photo} alt="" />}</span>
                <div><b>{props.name || f.handle}</b><span>{f.handle} · {f.city || "Singapore"}</span></div>
              </div>
              <ul className="ob-clock">
                <li><b>1</b>apply to a gig you like, and the venue replies</li>
                <li><b>2</b>once they agree, show your code to the waiter within 7 days</li>
                <li><b>3</b>film it and hand in the video within 14 days</li>
              </ul>
            </>
          )}

          {err && <p className="gl-msg bad" role="alert">{err}</p>}

          <div className="gl-bottom">
            {step > 1 ? <button type="button" className="gl-link" onClick={() => { setErr(""); setStep(step - 1); }}>← Back</button> : <span />}
            <button type="button" className="gl-round wide" onClick={next} disabled={busy} aria-label={step === 4 ? "Finish" : "Next"}>
              {busy ? "…" : step === 4 ? "Open the door" : "→"}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
