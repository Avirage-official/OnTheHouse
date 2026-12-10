"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items: [string, string][] = [
  ["/admin", "Overview"],
  ["/admin/approvals", "Approvals"],
  ["/admin/venues", "Venues"],
  ["/admin/creators", "Creators"],
  ["/admin/settings", "Settings"],
  ["/admin/audit", "Audit log"],
  ["/admin/password", "My account"],
];

export default function AdminNav() {
  const path = usePathname();
  const on = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));
  return (
    <nav className="adm-nav" aria-label="Admin menu">
      {items.map(([href, label]) => (
        <Link key={href} href={href} className={on(href) ? "on" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
