import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Staff · OnTheHouse",
  robots: { index: false, follow: false },
};

export default function AdminLogin() {
  return (
    <main className="enter staff">
      <h1 className="enter-title">Staff entrance</h1>
      <p className="enter-sub">Sign-in isn&apos;t connected yet.</p>
      <form className="panel" aria-disabled="true">
        <label>
          Email
          <input type="email" disabled />
        </label>
        <label>
          Password
          <input type="password" disabled />
        </label>
        <p className="notice">
          This page is a placeholder. Real sign-in with a second step comes
          with the database.
        </p>
      </form>
    </main>
  );
}
