"use client";

import "../../enter/enter.css";
import "../profile.css";
import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { shrink } from "@/lib/shrink";
import Scene from "../../enter/Scene";

type F = { handle: string; instagram: string; tiktok: string; bio: string; city: string; phone: string; interests: string[]; avatarPath: string };
const TAGS = ["Food", "Cafés", "Brunch", "Desserts", "Bars and nightlife", "Fine dining", "Street food", "Travel and stays", "Lifestyle", "Wellness"];

export default function EditProfile({ userId, photoUrl, initial }: { userId: string; photoUrl: string | null; initial: F }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [photo, setPhoto] = useState(photoUrl);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const set = (k: keyof F) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  const toggle = (t: string) =>
    setF((v) => ({ ...v, interests: v.interests.includes(t) ? v.interests.filter((x) => x !== t) : v.interests.length < 8 ? [...v.interests, t] : v.interests }));

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const img = e.target.files?.[0];
    if (!img) return;
    setErr("");
    if (!img.type.startsWith("image/")) return setErr("Choose an image file.");
    setBusy(true);
    try {
      const blob = await shrink(img);
      const path = `${userId}/avatar.jpg`;
      const { error } = await createClient().storage.from("avatars").upload(path, blob, { upsert: true, contentType: "image/jpeg" });
      if (error) throw new Error(error.message);
      setF((v) => ({ ...v, avatarPath: path }));
      setPhoto(URL.createObjectURL(blob));
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Couldn't upload that photo.");
    }
    setBusy(false);
  }

  async function save() {
    setErr("");
    if (!f.handle.trim()) return setErr("Add your handle.");
    if (!f.instagram.trim() && !f.tiktok.trim()) return setErr("Add your Instagram or TikTok.");
    if (f.interests.length === 0) return setErr("Pick at least one thing you film.");
    setBusy(true);
    const { error } = await createClient().from("profiles").update({
      handle: f.handle.trim(), instagram: f.instagram.trim() || null, tiktok: f.tiktok.trim() || null,
      bio: f.bio.trim() || null, city: f.city.trim() || null, phone: f.phone.trim() || null,
      interests: f.interests, avatar_path: f.avatarPath,
    }).eq("id", userId);
    if (error) { setErr(error.message); setBusy(false); return; }
    router.push("/profile");
    router.refresh();
  }

  return (
    <main className="gl pf">
      <div className="pf-fixed"><Scene door={false} /></div>
      <div className="pf-edit">
        <div className="gl-card ob-card">
          <div className="gl-top"><span className="gl-brand">Edit profile</span><Link className="gl-link" href="/profile">Cancel</Link></div>
          <div className="ob-photo">
            <button type="button" className="ob-avatar" onClick={() => file.current?.click()} aria-label="Change your profile photo">
              {photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={photo} alt="Your profile photo" /> : <span>Add photo</span>}
            </button>
            <input ref={file} type="file" accept="image/*" hidden onChange={pick} />
            <p>Tap the photo to change it.</p>
          </div>
          <div className="gl-fields ob">
            <label className="gl-field"><span className="gl-ico" aria-hidden="true">@</span><input value={f.handle} onChange={set("handle")} placeholder="your handle" aria-label="Handle" /></label>
            <label className="gl-field"><span className="gl-ico" aria-hidden="true">Ig</span><input value={f.instagram} onChange={set("instagram")} placeholder="Instagram link or @name" aria-label="Instagram" /></label>
            <label className="gl-field"><span className="gl-ico" aria-hidden="true">Tk</span><input value={f.tiktok} onChange={set("tiktok")} placeholder="TikTok link or @name" aria-label="TikTok" /></label>
            <label className="gl-field tall"><textarea value={f.bio} onChange={set("bio")} maxLength={160} rows={2} placeholder="A short bio, 160 characters" aria-label="Bio" /></label>
            <label className="gl-field"><span className="gl-ico" aria-hidden="true">#</span><input value={f.city} onChange={set("city")} placeholder="city" aria-label="City" /></label>
            <label className="gl-field"><span className="gl-ico" aria-hidden="true">+</span><input value={f.phone} onChange={set("phone")} placeholder="phone, optional" aria-label="Phone, optional" type="tel" /></label>
          </div>
          <p className="ob-note">What you film (up to 8)</p>
          <div className="ob-chips">
            {TAGS.map((t) => (
              <button key={t} type="button" className={f.interests.includes(t) ? "on" : ""} aria-pressed={f.interests.includes(t)} onClick={() => toggle(t)}>{t}</button>
            ))}
          </div>
          {err && <p className="gl-msg bad" role="alert">{err}</p>}
          <div className="gl-bottom">
            <span />
            <button type="button" className="gl-round wide" onClick={save} disabled={busy}>{busy ? "…" : "Save"}</button>
          </div>
        </div>
      </div>
    </main>
  );
}
