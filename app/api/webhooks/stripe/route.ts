// Stripe webhook: grant Pro credits + flip subscription at purchase time.
// Wire in the Stripe dashboard: add this URL as a webhook endpoint for
// checkout.session.completed (and customer.subscription.updated for
// renewals), then set STRIPE_WEBHOOK_SECRET + STRIPE_SECRET_KEY env vars.
export const dynamic = "force-dynamic";

import { createClient } from "@supabase/supabase-js";
import Stripe from "stripe";

const MONTHLY_MC = 25_000;   // 25 LC/month — keep in sync with supabase/monthly_grants.sql
const GRANT_REASON = "subscription_purchase";

export async function POST(request: Request) {
  const sig = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !secret) {
    return Response.json({ error: "webhook not configured" }, { status: 500 });
  }

  let event: Stripe.Event;
  try {
    const body = await request.text();
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "");
    event = stripe.webhooks.constructEvent(body, sig, secret);
  } catch (err) {
    return Response.json({ error: "invalid signature" }, { status: 400 });
  }

  // Only checkout completions grant credits; subscription.updated handles
  // renewals via the monthly job. Adjust handlers to your offer shape.
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata?.user_id || session.client_reference_id;
    if (!userId) {
      return Response.json({ error: "no user on session" }, { status: 400 });
    }

    const admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL || "",
      process.env.SUPABASE_SERVICE_ROLE_KEY || "",
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // 1. top off the opening balance (postgres-only grant: no self-grants)
    const { error: grantErr } = await admin.rpc("grant_credits", {
      p_user_id: userId,
      p_amount_mc: MONTHLY_MC,
      p_reason: GRANT_REASON,
    });

    // 2. flip the subscription flag the relay gates on
    const { error: subErr } = await admin
      .from("users")
      .update({ subscription: true })
      .eq("id", userId);

    if (grantErr || subErr) {
      console.error("[stripe] grant failed:", grantErr, subErr);
      return Response.json({ error: "grant failed" }, { status: 500 });
    }
    return Response.json({ ok: true, granted_mc: MONTHLY_MC });
  }

  return Response.json({ ok: true, ignored: event.type });
}
