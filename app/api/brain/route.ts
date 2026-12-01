// app/api/brain/route.ts — Ritual's own door for the extended brain.
// Each person's account session IS Levi's extended brain: notebooks, cards,
// highlights — RLS-scoped to the caller, never cross-account.
// Levi (the scripture heart) reads this with the user's token when the user
// is in session; a future Ritual MCP server exposes the same door to agents.
import { bearerToken, createBearerClient } from "@/utils/supabase/bearer";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const token = bearerToken(request);
  if (!token) {
    return Response.json({ error: "Login required.", code: "auth_required" }, { status: 401 });
  }
  const supabase = createBearerClient(token);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return Response.json({ error: "Login required.", code: "auth_required" }, { status: 401 });
  }

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  const [profileRes, notebooksRes, flashcardsRes, highlightsRes] = await Promise.all([
    supabase.from("users").select("subscription, tier, credit_balance_mc").eq("id", user.id).maybeSingle(),
    supabase.from("notebooks").select("id, title, description, tags, notes, updated_at").eq("user_id", user.id),
    supabase.from("flashcards").select("id, kind, front, back, lexical, source_ref, tags").eq("user_id", user.id),
    supabase.from("highlights").select("id, ref, text").eq("user_id", user.id),
  ]);

  let notebooks = notebooksRes.data || [];
  if (q) {
    notebooks = notebooks.filter(
      (n) =>
        String(n.title || "").toLowerCase().includes(q) ||
        String(n.description || "").toLowerCase().includes(q) ||
        (n.notes || []).some((line: string) => String(line).toLowerCase().includes(q))
    );
  }

  return Response.json({
    ok: true,
    profile: profileRes.data || { subscription: false, tier: "free", credit_balance_mc: 0 },
    count: { notebooks: notebooks.length, flashcards: (flashcardsRes.data || []).length, highlights: (highlightsRes.data || []).length },
    notebooks,
    flashcards: flashcardsRes.data || [],
    highlights: highlightsRes.data || [],
  });
}
