import Link from "next/link";

const Door = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 21V8a6 6 0 0 1 12 0v13" /><path d="M4 21h16" /></svg>
);
const Ticket = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9a2 2 0 0 0 0 6v3h18v-3a2 2 0 0 1 0-6V6H3z" /></svg>
);
const User = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></svg>
);

// Gigs and My gigs arrive with the gig list; until then they are shown but not tappable.
export default function TabBar() {
  return (
    <nav className="pf-tabs" aria-label="Main">
      <span className="pf-tab off" aria-disabled="true">{Door}<span>Gigs</span></span>
      <span className="pf-tab off" aria-disabled="true">{Ticket}<span>My gigs</span></span>
      <Link href="/profile" className="pf-tab on" aria-current="page">{User}<span>Profile</span></Link>
    </nav>
  );
}
