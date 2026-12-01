// Bearer-token Supabase client for API routes.
// Ritual is a static frontend: its session lives in localStorage and every
// /api call carries `Authorization: Bearer <access_token>`. This mirrors that
// into a server client so RLS resolves to the calling user.
// NOTE: plain env names (not NEXT_PUBLIC_*) — NEXT_PUBLIC_ values can be
// baked into server bundles at build time; these must read the live process env.
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL || "https://ytdqqnhvcxqgtrllmimo.supabase.co";
const key =
  process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_HToEcHXER8w55aaDc5VOIA_BEyjOf-9";

export function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

export function createBearerClient(token: string) {
  return createSupabaseClient(url!, key!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
