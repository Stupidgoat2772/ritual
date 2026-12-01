// app/api/chat/route.ts — Levi the conversationalist.
// Paid users spend millicredits by usage; free users ride the $0 Nemotron —
// except in DEMO_MODE, where free accounts burn their demo budget on the paid
// model (3 credits = 3000 mLC of high-reasoning coverage).
import { streamText } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { bearerToken, createBearerClient } from "@/utils/supabase/bearer";
import { getBalance, spend, usdToMC, proOfferActive } from "../lib/credits";
import { CHAT_SYSTEM, brainContext } from "../lib/prompts";
import { chatGround } from "../lib/levi";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_CHAT_OUTPUT_TOKENS = 4000; // free model (non-reasoning) — plenty
// Pro chat rides a reasoning model; its reasoning tokens count against the
// output budget, so a small cap leaves zero room for the answer on long
// queries. Use the same long-output budget as studies (16384) and max
// reasoning — the model stops early ("stop") on short answers, so the cap
// is only a ceiling, not a target.
const PRO_CHAT_OUTPUT_TOKENS = parseInt(process.env.RITUAL_MAX_TOKENS || "16384", 10);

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
  const history = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
  if (!history.length) return Response.json({ error: "Empty message" }, { status: 400 });

  const { data: profile } = await supabase
    .from("users")
    .select("subscription, tier, pro_tokens")
    .eq("id", user.id)
    .single();

  const isPaid = profile?.subscription || profile?.tier === "paid";
  const mode = body.mode === "pro" ? "pro" : "free";

  // Pro mode: subscribers always; free users draw from their token pool.
  // ONE currency for chat and studies — actual tokens, burned by usage.
  let usePro = false;
  let useProTokens = false; // free user spending their own pro-token pool
  if (mode === "pro") {
    if (isPaid) {
      usePro = true;
    } else {
      useProTokens = proOfferActive() && Number(profile?.pro_tokens || 0) > 0;
      usePro = useProTokens;
      if (!usePro) {
        return Response.json({ error: "No pro credits available", code: "no_pro_credits" }, { status: 402 });
      }
    }
  }

  const key = usePro ? process.env.RITUAL_AI_KEY_PAID : process.env.RITUAL_AI_KEY_FREE;
  if (!key) {
    return Response.json(
      { error: "Generation unavailable — server keys not configured.", code: "keys_missing" },
      { status: 503 }
    );
  }

  const inRate = parseFloat(process.env.RITUAL_PRO_RATE_IN || "0.19");
  const outRate = parseFloat(process.env.RITUAL_PRO_RATE_OUT || "3.03");

  if (usePro && isPaid) {
    const balance = await getBalance(supabase);
    // Worst-case estimate for this turn: full output window + history tokens.
    const histTokens = history.reduce((n: number, m: any) => n + Math.ceil((m.text?.length || 0) / 3.4), 0);
    const worstUsd = ((histTokens + 1500) * inRate + MAX_CHAT_OUTPUT_TOKENS * outRate) / 1_000_000;
    if (balance < usdToMC(worstUsd)) {
      return Response.json(
        { error: "Your Levi balance is too low for this generation. It refills with your subscription or a top-up.", code: "insufficient_credits" },
        { status: 402 }
      );
    }
  }

  // chat/completions transport: OpenRouter's /responses surface is flaky for
  // :free models (empty first streams) and mislabels them non-reasoning.
  const provider = createOpenAICompatible({
    name: "openrouter",
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: key,
  });
  const model = usePro
    ? process.env.RITUAL_MODEL || "anthropic/claude-sonnet-4.5"
    : process.env.RITUAL_MODEL_FREE || "nvidia/nemotron-3-ultra-550b-a55b:free";

  const historyMsgs = history.map((m: any) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: String(m.text || ""),
  }));

  // The extended brain: this account's own notes + recent studies, injected
  // as their voice (never as evidence).
  let brain = "";
  try {
    const [nbRes, stRes] = await Promise.all([
      supabase.from("notebooks").select("title, notes").eq("user_id", user.id)
        .order("updated_at", { ascending: false }).limit(4),
      supabase.from("studies").select("title, query").eq("user_id", user.id)
        .order("created_at", { ascending: false }).limit(5),
    ]);
    brain = brainContext(nbRes.data || [], stRes.data || []);
  } catch {
    brain = "";
  }

  // Ground the turn in the Levi scripture database when it is reachable.
  // Fails closed: if Levi is down, the model answers from weights as before.
  const lastUserText = String(
    [...history].reverse().find((m: any) => (m.role || "") !== "assistant")?.text || ""
  );
  const ground = lastUserText ? await chatGround(lastUserText) : "";

  const result = await streamText({
    model: provider(model),
    system: CHAT_SYSTEM + (ground ? `\n\n${ground}` : "") + brain, // v6: system goes in its own slot, not messages[]
    messages: historyMsgs as any,
    temperature: 0.7,
    maxOutputTokens: usePro ? PRO_CHAT_OUTPUT_TOKENS : MAX_CHAT_OUTPUT_TOKENS,
    providerOptions: {
      // OpenRouter's reasoning param (not OpenAI's reasoning_effort, which it ignores).
      openrouter: { reasoning: { effort: process.env.RITUAL_REASONING_EFFORT || "high" } },
    },
    onFinish: async ({ usage }) => {
      const usedTokens = (usage?.inputTokens || 0) + (usage?.outputTokens || 0);
      if (usePro && isPaid) {
        const costUsd = ((usage?.inputTokens || 0) * inRate + (usage?.outputTokens || 0) * outRate) / 1_000_000;
        await spend(supabase, usdToMC(costUsd), "chat", { model: model || "unknown", tokens: usedTokens });
      } else if (useProTokens) {
        try {
          await supabase.rpc("spend_pro_tokens", { p_amount: usedTokens });
        } catch (e) {
          console.error("[ritual] pro-token spend failed:", e);
        }
      }
    },
  });

  return new Response(result.textStream.pipeThrough(new TextEncoderStream()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
