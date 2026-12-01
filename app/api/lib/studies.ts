import type { SupabaseClient } from "@supabase/supabase-js";

// Study storage helper — writes generation output into the user-scoped
// `studies` table (RLS insert policy = own rows only).

export function parseStudy(markdown: string, query: string, date: string) {
  const firstHeading = markdown.split("\n").find((l) => l.startsWith("# "));
  const title = firstHeading ? firstHeading.slice(2).trim() : `Study ${date}`;
  const slugRaw = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  const slug = slugRaw || `study_${Date.now()}`;
  return { title, slug };
}

export async function saveStudy(opts: {
  supabase: SupabaseClient;
  userId: string;
  markdown: string;
  query: string;
  date: string;
  cost?: number;
}) {
  const { title, slug } = parseStudy(opts.markdown, opts.query, opts.date);
  const { error } = await opts.supabase.from("studies").insert({
    user_id: opts.userId,
    slug,
    title,
    query: opts.query,
    study_date: opts.date,
    markdown: opts.markdown,
    cost: opts.cost ?? 0,
  });
  if (error) console.error("[ritual] study insert failed:", error.message);
  else console.log(`[ritual] saved study: ${slug}`);
}
