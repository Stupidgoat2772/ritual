// app/api/verse/route.ts — per-verse teaching ("Ask Levi about this verse").
// Same tier-key selection as /api/study; output is streamed, not stored.
import { streamText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { bearerToken, createBearerClient } from "@/utils/supabase/bearer";
import { getBalance, spend, usdToMC } from "../lib/credits";
import { VERSE_PROMPT } from "../lib/prompts";
import { compactVerse } from "../lib/levi";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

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
  const ref = String(body.ref || "").trim();
  const text = String(body.text || "").trim();
  if (!ref || !text) return Response.json({ error: "ref and text required" }, { status: 400 });
  if (text.length > 20000) return Response.json({ error: "Verse text too long" }, { status: 400 });

  const { data: profile } = await supabase
    .from("users")
    .select("subscription, tier")
    .eq("id", user.id)
    .single();

  const tier = profile?.subscription || profile?.tier === "paid" ? "paid" : "free";
  const key = tier === "paid" ? process.env.RITUAL_AI_KEY_PAID : process.env.RITUAL_AI_KEY_FREE;
  if (!key) {
    return Response.json(
      { error: "Generation unavailable — server keys not configured.", code: "keys_missing" },
      { status: 503 }
    );
  }

  const provider = createOpenAI({ baseURL: "https://openrouter.ai/api/v1", apiKey: key });
  const model =
    tier === "paid"
      ? process.env.RITUAL_MODEL || "anthropic/claude-sonnet-4.5"
      : process.env.RITUAL_MODEL_FREE || "nvidia/nemotron-3-ultra-550b-a55b:free";
  const inRate = parseFloat(process.env.RITUAL_PRO_RATE_IN || "0.19");
  const outRate = parseFloat(process.env.RITUAL_PRO_RATE_OUT || "3.03");

  if (tier === "paid") {
    const balance = await getBalance(supabase);
    const worstUsd = ((2000 + text.length / 3.4) * inRate + 1400 * outRate) / 1_000_000;
    if (balance < usdToMC(worstUsd)) {
      return Response.json(
        { error: "Your Levi balance is too low for this generation. It refills with your subscription or a top-up.", code: "insufficient_credits" },
        { status: 402 }
      );
    }
  }

  // Ground the teaching in the live Levi database (original language, cross-refs).
  // Fails closed: everything still works from the KJV text the client supplied.
  const ground = await compactVerse(ref);
  const sourcesBlock = ground
    ? `\n\n${ground}\n`
    : "";

  const result = await streamText({
    model: provider(model),
    prompt: VERSE_PROMPT
      .replaceAll("{ref}", ref)
      .replaceAll("{text}", text)
      .replaceAll("{sources}", sourcesBlock),
    temperature: 0.7,
    maxOutputTokens: 1400,
    providerOptions: {
      openai: { reasoningEffort: process.env.RITUAL_REASONING_EFFORT || "high" },
    },
    onFinish: async ({ usage }) => {
      if (tier !== "paid") return;
      const costUsd = ((usage?.inputTokens || 0) * inRate + (usage?.outputTokens || 0) * outRate) / 1_000_000;
      await spend(supabase, usdToMC(costUsd), "verse", {
        model: model || "unknown",
        ref: ref.slice(0, 60),
      });
    },
  });

  return new Response(result.textStream.pipeThrough(new TextEncoderStream()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
