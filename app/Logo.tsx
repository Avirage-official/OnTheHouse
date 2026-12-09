"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";

export default function Logo() {
  const router = useRouter();
  const count = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function onClick(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    count.current += 1;
    if (timer.current) clearTimeout(timer.current);
    if (count.current >= 5) {
      count.current = 0;
      router.push("/admin/login");
      return;
    }
    timer.current = setTimeout(() => {
      count.current = 0;
    }, 1800);
  }

  return (
    <a className="logo" href="#top" onClick={onClick}>
      <i aria-hidden="true" />
      OnTheHouse
    </a>
  );
}
