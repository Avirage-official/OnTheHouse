import type { Metadata } from "next";
import ResetClient from "./ResetClient";

export const metadata: Metadata = { title: "New password · OnTheHouse", robots: { index: false, follow: false } };

export default function ResetPage() {
  return (
    <main className="enter staff">
      <h1 className="enter-title">New password</h1>
      <ResetClient />
    </main>
  );
}
