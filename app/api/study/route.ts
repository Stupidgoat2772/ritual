// app/api/study/route.ts — study generation (ADR-009).
// Bearer session -> profile tier -> free/paid server key -> AI SDK ->
// streamed markdown -> saved to the user-scoped studies table.
// TODO(open): Redis rate limiting + (user, query) dedupe against double-send farming.
import { streamText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { bearerToken, createBearerClient } from "@/utils/supabase/bearer";
import { getBalance, spend, usdToMC, proOfferActive } from "../lib/credits";
import { STUDY_PROMPT } from "../lib/prompts";
import { saveStudy } from "../lib/studies";
import { studyGround } from "../lib/levi";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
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

  const body = await request.json().catch(() => ({}));
  const query = String(body.query || "").trim();
  if (!query) return Response.json({ error: "Empty query" }, { status: 400 });

  const { data: profile } = await supabase
    .from("users")
    .select("subscription, tier")
    .eq("id", user.id)
    .single();

  const tier = profile?.subscription || profile?.tier === "paid" ? "paid" : "free";
  const isPaid = tier === "paid";

  // December 2026 offer: free accounts carry 3 pro study credits, use-or-lose.
  // A pro study costs 1 credit and routes to the paid model, server-side only.
  const creditsActive = !isPaid && proOfferActive();
  const { data: profile_cred } = isPaid
    ? { data: null }
    : await supabase.from("users").select("pro_tokens").eq("id", user.id).single();
  const offerTokens = Number(profile_cred?.pro_tokens ?? 0);
  const useOfferCredit = creditsActive && !isPaid && offerTokens > 0;

  const key = isPaid || useOfferCredit ? process.env.RITUAL_AI_KEY_PAID : process.env.RITUAL_AI_KEY_FREE;
  if (!key) {
    return Response.json(
      { error: "Generation unavailable — server keys not configured.", code: "keys_missing" },
      { status: 503 }
    );
  }

  // ── Tier caps ───────────────────────────────────────────────────────
  const MONTHLY_FREE_STUDIES = 15;
  // Pro: daily spend ceiling, env-tunable. Generosity spec: ~$30 over ~2 days.
  // Solvency is the bank cap's job (300 LC) + model-price deflation, not this.
  const dailyCapUsd = parseFloat(process.env.RITUAL_PRO_DAILY_CAP_USD || "15.00");
  const now = new Date();
  const monthStartISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;

  if (!isPaid) {
    const { count } = await supabase
      .from("studies")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .gte("study_date", monthStartISO);
    if ((count || 0) >= MONTHLY_FREE_STUDIES) {
      return Response.json(
        { error: `Free plan limit reached: ${MONTHLY_FREE_STUDIES} studies this month. Upgrade for unlimited studies.`, code: "monthly_limit" },
        { status: 429 }
      );
    }
  } else {
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const { data: todayRows } = await supabase
      .from("studies")
      .select("cost")
      .eq("user_id", user.id)
      .gte("created_at", dayStart.toISOString());
    const dailyCost = (todayRows || []).reduce((sum, r) => sum + (r.cost || 0), 0);
    if (dailyCost >= dailyCapUsd) {
      return Response.json(
        { error: "Daily generation budget reached. It resets at midnight (UTC).", code: "daily_credit_limit" },
        { status: 429 }
      );
    }
  }

  const provider = createOpenAI({ baseURL: "https://openrouter.ai/api/v1", apiKey: key });
  const model = isPaid || useOfferCredit
    ? process.env.RITUAL_MODEL || "anthropic/claude-sonnet-4.5"
    : process.env.RITUAL_MODEL_FREE || "nvidia/nemotron-3-ultra-550b-a55b:free";
  const maxOutputTokens = isPaid || useOfferCredit
    ? parseInt(process.env.RITUAL_MAX_TOKENS || "16384", 10)
    : parseInt(process.env.RITUAL_MAX_TOKENS_FREE || "8000", 10);
  const inRate = parseFloat(process.env.RITUAL_PRO_RATE_IN || "0.19");
  const outRate = parseFloat(process.env.RITUAL_PRO_RATE_OUT || "3.03");
  const date = now.toISOString().split("T")[0];

  // Credits: gate the worst case up front, charge the actual burn on finish.
  if (isPaid) {
    const balance = await getBalance(supabase);
    const worstUsd = ((2000 + query.length / 3.4) * inRate + maxOutputTokens * outRate) / 1_000_000;
    if (balance < usdToMC(worstUsd)) {
      return Response.json(
        { error: "Your Levi balance is too low for this generation. It refills with your subscription or a top-up.", code: "insufficient_credits" },
        { status: 402 }
      );
    }
  }

  // Ground the study in the passages Levi assembles for this query.
  // Fails closed: no sources means the prompt keeps its original shape.
  const ground = await studyGround(query);
  const sourcesBlock = ground
    ? `\n\n${ground}\n`
    : "";

  const result = await streamText({
    model: provider(model),
    prompt: STUDY_PROMPT
      .replaceAll("{query}", query)
      .replaceAll("{date}", date)
      .replaceAll("{sources}", sourcesBlock),
    temperature: 0.7,
    maxOutputTokens,
    // Reasoning on: operator wants maximum reasoning always (env-tunable).
    providerOptions: {
      openai: { reasoningEffort: process.env.RITUAL_REASONING_EFFORT || "high" },
    },
    onFinish: async ({ text, usage }) => {
      const costUsd =
        ((usage?.inputTokens || 0) * inRate + (usage?.outputTokens || 0) * outRate) / 1_000_000;
      await saveStudy({ supabase, userId: user.id, markdown: text, query, date, cost: costUsd });
      if (isPaid) {
        const actualMc = usdToMC(costUsd);
        try {
          await spend(supabase, actualMc, "study", {
            model: model || "unknown",
            query: query.slice(0, 120),
            tokens: (usage?.inputTokens || 0) + (usage?.outputTokens || 0),
          });
        } catch (e) {
          console.error("[ritual] credit spend failed after generation:", e);
        }
      } else if (useOfferCredit) {
        const usedTokens = (usage?.inputTokens || 0) + (usage?.outputTokens || 0);
        try {
          await supabase.rpc("spend_pro_tokens", { p_amount: usedTokens });
        } catch (e) {
          console.error("[ritual] pro-token spend failed after generation:", e);
        }
      }
    },
  });

  return new Response(result.textStream.pipeThrough(new TextEncoderStream()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
