// Levi credits — millicredit (mLC) accounting shared by every Levi surface.
// 1 LC = 1000 mLC = $1 of pro inference. Spend path is an atomic, non-negative
// SECURITY DEFINER RPC; grants are service-side only.
import type { SupabaseClient } from "@supabase/supabase-js";

export const MC_PER_USD = 1000;

// Launch offer window: 3 pro credits granted now through Dec 31 2026
// (the grant closes on the New Year; granted credits never expire).
export function proOfferActive(): boolean {
  return Date.now() < Date.UTC(2027, 0, 1);
}

export function usdToMC(costUsd: number): number {
  return Math.max(1, Math.round(costUsd * MC_PER_USD));
}

export async function getBalance(supabase: SupabaseClient): Promise<number> {
  const { data } = await supabase.from("users").select("credit_balance_mc").maybeSingle();
  return data?.credit_balance_mc ?? 0;
}

export async function spend(
  supabase: SupabaseClient,
  amountMc: number,
  reason: string,
  meta: Record<string, unknown> = {}
): Promise<number> {
  const { data, error } = await supabase.rpc("spend_credits", {
    p_amount_mc: amountMc,
    p_reason: reason,
    p_meta: meta,
  });
  if (error) throw new Error(`credit spend failed: ${error.message}`);
  return data as number; // new balance
}
