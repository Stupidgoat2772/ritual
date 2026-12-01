// app/api/study/[id]/route.ts — fetch one study's markdown.
import { bearerToken, createBearerClient } from "@/utils/supabase/bearer";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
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

  const { id } = await params;
  const { data, error } = await supabase
    .from("studies")
    .select("markdown")
    .eq("id", id)
    .maybeSingle();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!data) return Response.json({ error: "Study not found" }, { status: 404 });

  return new Response(data.markdown, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
