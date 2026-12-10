import Link from "next/link";
import { type Gig, lengthText, priceText } from "@/lib/gigs";

export default function GigCard({ g, photo, match, index }: { g: Gig; photo: string | null; match: boolean; index: number }) {
  const status = g.my_status;
  return (
    <article className="gg-card">
      <Link href={`/gigs/${g.id}`} className="gg-photo" aria-label={`${g.offer} at ${g.venue_name}`}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" loading={index < 2 ? "eager" : "lazy"} />
        ) : (
          <span className={`gg-ph p${index % 3}`} aria-hidden="true" />
        )}
        {match && <span className="gg-glass gg-match">Great match</span>}
        {status && <span className="gg-glass gg-state">{status === "applied" ? "Applied" : status === "countered" ? "Reply needed" : "Yours"}</span>}
        {g.photos.length > 1 && (
          <span className="gg-dots" aria-hidden="true">
            {g.photos.slice(0, 5).map((p, i) => (<i key={p} className={i === 0 ? "on" : ""} />))}
          </span>
        )}
      </Link>
      <Link href={`/gigs/${g.id}`} className="gg-text">
        <b>{g.venue_name}{g.area ? ` · ${g.area}` : ""}</b>
        <span>{g.offer}</span>
        <span className="mut">{lengthText(g)} video · {g.spots_left === 1 ? "1 spot left" : `${g.spots_left} spots left`}</span>
        <strong>{priceText(g)}</strong>
      </Link>
    </article>
  );
}
