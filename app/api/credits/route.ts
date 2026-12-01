// app/api/credits/route.ts — the user's Levi balance + recent ledger.
import { bearerToken, createBearerClient } from "@/utils/supabase/bearer";
import { proOfferActive } from "../lib/credits";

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

  const { data: profile } = await supabase
    .from("users")
    .select("credit_balance_mc, subscription, tier, demo_credit_mc, pro_tokens")
    .eq("id", user.id)
    .maybeSingle();

  const { data: ledger } = await supabase
    .from("credits")
    .select("amount_mc, reason, meta, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);

  const proTokens = Number(profile?.pro_tokens ?? 0);
  // Client translates actual tokens -> human credits. 1 credit = 30,000 OUTPUT
  // tokens (a deep pro study at max reasoning, benchmarked 2026-11-24).
  return Response.json({
    balance_mc: profile?.credit_balance_mc ?? 0,
    demo_credit_mc: profile?.demo_credit_mc ?? 0,
    pro_tokens: proTokens,
    pro_credits: Math.round((proTokens / 30000) * 10) / 10,
    pro_tokens_per_credit: 30000,
    pro_credits_active: proOfferActive(),
    subscription: !!profile?.subscription,
    tier: profile?.tier || "free",
    ledger: ledger || [],
  });
}
