// app/api/studies/route.ts — list the signed-in user's generated studies
// (from the user-scoped studies table; RLS = own rows only).
import { bearerToken, createBearerClient } from "@/utils/supabase/bearer";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const token = bearerToken(request);
  if (!token) {
    return Response.json({ error: "Login required. Open Account to sign in.", code: "auth_required" }, { status: 401 });
  }
  const supabase = createBearerClient(token);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return Response.json({ error: "Login required. Open Account to sign in.", code: "auth_required" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("studies")
    .select("id, slug, title, query, study_date, created_at")
    .order("created_at", { ascending: false });

  if (error) return Response.json({ error: error.message }, { status: 500 });

  // Shape matches the historical /api/studies list the frontend renders.
  return Response.json(
    (data || []).map((s) => ({
      id: s.id,
      title: s.title || s.slug,
      date: s.study_date || s.created_at?.slice(0, 10) || "",
      query: s.query || "",
      file: `${s.slug || s.id}.md`,
    }))
  );
}
