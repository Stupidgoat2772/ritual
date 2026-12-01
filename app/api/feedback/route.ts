// app/api/feedback/route.ts — users submit feedback + support notes.
// RLS: anyone may INSERT (signed-in rows carry their uid, anonymous rows are
// null); there are no SELECT policies, so only service_role (admin) reads.
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { bearerToken, createBearerClient } from "@/utils/supabase/bearer";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://ytdqqnhvcxqgtrllmimo.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_HToEcHXER8w55aaDc5VOIA_BEyjOf-9";

export async function POST(request: Request) {
  let body: any;
  try { body = await request.json(); } catch { body = {}; }

  const message = String(body?.message || "").trim();
  const email = String(body?.email || "").trim().slice(0, 255);
  const kind = ["feedback", "bug", "support"].includes(String(body?.kind)) ? String(body.kind) : "feedback";

  if (!message) return Response.json({ error: "message required" }, { status: 400 });
  if (message.length > 20000) return Response.json({ error: "message too long" }, { status: 400 });

  // Signed-in callers carry their own JWT; anonymous callers use the anon key
  // (no Authorization header — an empty Bearer is rejected by Supabase).
  const token = bearerToken(request);
  let supabase;
  let userId: string | null = null;
  if (token) {
    supabase = createBearerClient(token);
    try {
      const { data } = await supabase.auth.getUser();
      userId = data.user?.id || null;
    } catch { userId = null; }
  } else {
    supabase = createSupabaseClient(SUPABASE_URL, SUPABASE_KEY);
  }

  const { error } = await supabase
    .from("feedback")
    .insert({ user_id: userId, email: email || null, kind, message });

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
  return Response.json({ ok: true });
}