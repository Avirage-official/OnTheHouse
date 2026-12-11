"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type G = { id: string; venue: string; offer: string; pays: number; status: string | null; spots: number };

export default function ApplyBar({ gig }: { gig: G }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState(false);
  const [rights, setRights] = useState(false);
  const [note, setNote] = useState("");
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    setErr("");
    if (!brief || !rights) return setErr("Tick both boxes to continue.");
    const n = extra.trim() === "" ? null : Number(extra);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 1000)) return setErr("Enter a whole number between 0 and 1000, or leave it empty.");
    setBusy(true);
    const { error } = await createClient().rpc("apply_gig", {
      p_campaign: gig.id, p_rights_accepted: rights, p_note: note.trim() || null, p_extra_sgd: n && n > 0 ? n : null,
    });
    if (error) { setErr(error.message); setBusy(false); return; }
    router.push("/profile");
    router.refresh();
  }

  const label = gig.status ? "View in your profile" : gig.spots <= 0 ? "This gig is full" : "Apply for this gig";
  return (
    <>
      <div className="sh-bar">
        <div className="sh-bar-price"><small>You pay</small><b>{gig.pays > 0 ? `$${gig.pays}` : "Free"}</b></div>
        {gig.status || gig.spots <= 0 ? (
          gig.status ? <Link href="/profile" className="sh-apply alt">{label}</Link> : <span className="sh-apply off">{label}</span>
        ) : (
          <button type="button" className="sh-apply" onClick={() => setOpen(true)}>{label}</button>
        )}
      </div>

      {open && (
        <div className="ap-back" role="dialog" aria-modal="true" aria-label={`Apply to ${gig.venue}`} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="ap-sheet">
            <div className="ap-grip" aria-hidden="true" />
            <h2>Apply to {gig.venue}</h2>
            <p className="ap-sub">{gig.offer}{gig.pays > 0 ? ` · You pay $${gig.pays} to the venue` : ""}</p>
            <label className="ap-check"><input type="checkbox" checked={brief} onChange={(e) => setBrief(e.target.checked)} /><span>I&apos;ve read what they&apos;d like me to film.</span></label>
            <label className="ap-check"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /><span>The venue may repost my video.</span></label>
            <p className="ap-q">Anything extra? <span>Optional</span></p>
            <textarea rows={2} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} aria-label="Extra request" placeholder="e.g. Can I bring a plus-one? I'd love to try the tasting menu too." />
            <div className="ap-amt">
              <label htmlFor="extra">I can cover an extra</label>
              <div><span>$</span><input id="extra" inputMode="numeric" value={extra} onChange={(e) => setExtra(e.target.value.replace(/[^0-9]/g, ""))} placeholder="0" /></div>
            </div>
            <p className="ap-note">Payment is between you and the venue, at the venue. OnTheHouse never takes or holds money, and you never have to pay to take part.</p>
            {err && <p className="ap-err" role="alert">{err}</p>}
            <button type="button" className="sh-apply wide" onClick={send} disabled={busy}>{busy ? "Sending…" : "Send application"}</button>
            <p className="ap-foot">The venue replies within 48 hours.</p>
            <button type="button" className="ap-close" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}
