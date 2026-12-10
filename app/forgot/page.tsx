import type { Metadata } from "next";
import ForgotForm from "../auth/ForgotForm";

export const metadata: Metadata = { title: "Forgot password · OnTheHouse", robots: { index: false, follow: false } };

export default function Forgot() {
  return (
    <main className="enter staff">
      <ForgotForm />
      <p className="enter-sub"><a href="/enter">← Back to the house</a></p>
    </main>
  );
}
