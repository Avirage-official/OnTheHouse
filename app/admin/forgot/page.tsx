import type { Metadata } from "next";
import ForgotForm from "../../auth/ForgotForm";

export const metadata: Metadata = { title: "Staff password · OnTheHouse", robots: { index: false, follow: false } };

export default function StaffForgot() {
  return (
    <main className="enter staff">
      <ForgotForm />
      <p className="enter-sub"><a href="/admin/login">← Back to staff login</a></p>
    </main>
  );
}
