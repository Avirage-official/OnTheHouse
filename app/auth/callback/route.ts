import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Where the email-confirmation link lands after sign-up.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/home";
  const safe = next.startsWith("/") && !next.startsWith("//") ? next : "/home";
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${safe}`);
  }
  return NextResponse.redirect(`${origin}/enter`);
}
