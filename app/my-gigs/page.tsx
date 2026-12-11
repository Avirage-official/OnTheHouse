import { redirect } from "next/navigation";

// My gigs now lives on the profile page.
export default function MyGigs() {
  redirect("/profile");
}
