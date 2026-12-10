import type { SupabaseClient } from "@supabase/supabase-js";

export type Gig = {
  id: string; title: string; offer: string; brief: string; area: string | null; tags: string[];
  created_at: string; video_min_seconds: number | null; video_max_seconds: number | null;
  creator_pays_sgd: number; normal_price_sgd: number | null; must_include: string[]; avoid: string[];
  visit_window_days: number; submit_window_days: number;
  venue_name: string; venue_address: string | null; venue_instagram: string | null; venue_hours: string | null;
  spots_left: number; photos: string[]; my_status: string | null;
};

export const TAGS = ["Food", "Cafés", "Brunch", "Desserts", "Bars and nightlife", "Fine dining", "Street food", "Travel and stays", "Lifestyle", "Wellness"];

export const lengthText = (g: Pick<Gig, "video_min_seconds" | "video_max_seconds">) => {
  const a = g.video_min_seconds, b = g.video_max_seconds;
  if (a && b) return `${a} to ${b} sec`;
  if (b) return `Up to ${b} sec`;
  if (a) return `At least ${a} sec`;
  return "Any length";
};

export const priceText = (g: Pick<Gig, "creator_pays_sgd" | "normal_price_sgd">) =>
  g.creator_pays_sgd > 0
    ? `You pay $${g.creator_pays_sgd}${g.normal_price_sgd ? ` (usually $${g.normal_price_sgd})` : ""}`
    : "Free for you";

export const matchCount = (g: Pick<Gig, "tags">, interests: string[]) => g.tags.filter((t) => interests.includes(t)).length;

// Photos are in a private bucket, so each page view turns paths into short-lived links.
export async function signGigPhotos(supabase: SupabaseClient, gigs: Gig[], onlyFirst: boolean) {
  const paths = [...new Set(gigs.flatMap((g) => (onlyFirst ? g.photos.slice(0, 1) : g.photos)))];
  const map = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from("gig-photos").createSignedUrls(paths, 3600);
    for (const d of data ?? []) if (d.path && d.signedUrl) map.set(d.path, d.signedUrl);
  }
  return map;
}
