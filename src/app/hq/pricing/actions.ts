"use server";
import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { PLANS, PRICE_CURRENCIES } from "@/lib/plans";
import { ensureStripePrices, type PriceRow } from "@/lib/price-book";
import { billingConfigured, getStripe } from "@/lib/stripe";
import { logError } from "@/lib/safe-log";

export type PriceChange = { plan: string; currency: string; price: number; extra: number | null };
export type SaveResult = { ok?: number; error?: string; stripeErrors?: string[] };

/** Stripe needs whole forints, and at most 2 decimals everywhere else (3-decimal currencies end in 0). */
function validAmount(n: unknown, currency: string) {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0 || n > 10_000_000) return false;
  const decimals = currency === "HUF" ? 0 : 2;
  return Math.abs(Math.round(n * 10 ** decimals) - n * 10 ** decimals) < 1e-6;
}

/**
 * Save changed prices. Each change becomes a new active price version (the old one stays as history,
 * and existing subscribers keep it). New Stripe prices are created straight away when billing is on;
 * if Stripe fails the price is still saved and Stripe is retried at the next checkout.
 */
export async function savePrices(changes: PriceChange[]): Promise<SaveResult> {
  const me = await requirePlatformAdmin();
  if (!Array.isArray(changes) || changes.length === 0) return { error: "Nothing to save." };
  if (changes.length > PLANS.length * PRICE_CURRENCIES.length) return { error: "Too many changes." };

  for (const c of changes) {
    const plan = PLANS.find((p) => p.id === c.plan);
    if (!plan || !(PRICE_CURRENCIES as readonly string[]).includes(c.currency)) return { error: "Unknown plan or currency." };
    if (!validAmount(c.price, c.currency)) return { error: `${plan.name} ${c.currency}: price must be above 0 with at most ${c.currency === "HUF" ? "0" : "2"} decimals.` };
    if (plan.extraVehiclePrice && !validAmount(c.extra, c.currency))
      return { error: `${plan.name} ${c.currency}: extra vehicle price must be above 0 with at most ${c.currency === "HUF" ? "0" : "2"} decimals.` };
  }

  const admin = createAdminClient();
  const saved: string[] = [];
  for (const c of changes) {
    const { data, error } = await admin.rpc("hl_hq_set_price", {
      p_plan: c.plan,
      p_currency: c.currency,
      p_price: c.price,
      p_extra: c.plan === "starter" ? null : c.extra,
      p_user: me.id,
    });
    if (error) {
      logError("[hq] set price failed", error);
      revalidatePath("/hq/pricing");
      return { ok: saved.length, error: `Could not save ${c.plan} ${c.currency}. ${saved.length} change(s) before it were saved.` };
    }
    saved.push(data as string);
  }

  const stripeErrors: string[] = [];
  if (billingConfigured() && saved.length) {
    const { data: rows } = await admin.from("hl_plan_prices").select("*").in("id", saved);
    const stripe = getStripe();
    for (const r of (rows ?? []) as PriceRow[]) {
      try {
        await ensureStripePrices({ ...r, price: Number(r.price), extra_vehicle_price: r.extra_vehicle_price == null ? null : Number(r.extra_vehicle_price) }, stripe);
      } catch (err) {
        logError(`[hq] stripe price ${r.plan} ${r.currency}`, err);
        stripeErrors.push(`${r.plan} ${r.currency}: ${(err as { message?: string }).message ?? "Stripe error"}`);
      }
    }
  }

  revalidatePath("/hq/pricing");
  revalidatePath("/");
  return { ok: saved.length, stripeErrors: stripeErrors.length ? stripeErrors : undefined };
}
