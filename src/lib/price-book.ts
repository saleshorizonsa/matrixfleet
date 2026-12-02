import "server-only";
import { cache } from "react";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { PLANS, PRICE_CURRENCIES, type Currency, type Plan, type PriceBook } from "@/lib/plans";
import { logError } from "@/lib/safe-log";

/**
 * The live price list, managed in Matrix HQ (hl_plan_prices). The prices in plans.ts are only the
 * fallback when the database can't be read.
 */

export type PlanId = Plan["id"];
export type PriceRow = {
  id: string;
  plan: PlanId;
  currency: Currency;
  price: number;
  extra_vehicle_price: number | null;
  stripe_price_id: string | null;
  stripe_extra_price_id: string | null;
  active: boolean;
  created_at: string;
  created_by: string | null;
  replaced_at: string | null;
};
export type { PriceBook };

function fallbackBook(): PriceBook {
  const book = {} as PriceBook;
  for (const p of PLANS) {
    book[p.id] = {};
    for (const c of PRICE_CURRENCIES) book[p.id][c] = { price: p.price[c], extra: p.extraVehiclePrice?.[c] ?? null };
  }
  return book;
}

const num = (v: unknown) => (v == null ? null : Number(v));

/** Active price rows, per request. */
export const activePriceRows = cache(async (): Promise<PriceRow[] | null> => {
  try {
    const { data, error } = await createAdminClient().from("hl_plan_prices").select("*").eq("active", true);
    if (error) throw error;
    return (data ?? []).map((r) => ({ ...r, price: Number(r.price), extra_vehicle_price: num(r.extra_vehicle_price) })) as PriceRow[];
  } catch (err) {
    logError("[prices] could not read hl_plan_prices, using built-in prices", err);
    return null;
  }
});

export const getPriceBook = cache(async (): Promise<PriceBook> => {
  const book = fallbackBook();
  const rows = await activePriceRows();
  for (const r of rows ?? []) {
    if (!book[r.plan]) continue;
    book[r.plan][r.currency] = { price: r.price, extra: r.plan === "starter" ? null : r.extra_vehicle_price };
  }
  return book;
});

export async function activePrice(plan: PlanId, currency: string) {
  return (await activePriceRows())?.find((r) => r.plan === plan && r.currency === currency) ?? null;
}

/* ------------------------------------------------------------------ Stripe */

/** Stripe minor units: three-decimal currencies must be a multiple of 10 (Stripe rule). */
const THREE_DECIMAL = new Set(["BHD", "KWD", "OMR", "JOD", "TND"]);
export function toMinorUnits(amount: number, currency: string) {
  if (THREE_DECIMAL.has(currency)) return Math.round(amount * 100) * 10;
  return Math.round(amount * 100);
}

const PRODUCT_NAMES: Record<string, string> = {
  starter: "MatrixFleet Starter",
  growth: "MatrixFleet Growth",
  pro: "MatrixFleet Pro",
  growth_extra_vehicle: "MatrixFleet Growth – extra vehicle",
  pro_extra_vehicle: "MatrixFleet Pro – extra vehicle",
};

async function ensureProduct(stripe: Stripe, key: string) {
  const id = `matrixfleet_${key}`;
  try {
    return (await stripe.products.retrieve(id)).id;
  } catch (err) {
    if ((err as { code?: string }).code !== "resource_missing") throw err;
    return (await stripe.products.create({ id, name: PRODUCT_NAMES[key] ?? id, metadata: { app: "matrixfleet", key } })).id;
  }
}

async function createStripePrice(stripe: Stripe, key: string, currency: string, amount: number, plan: string, kind: "base" | "extra_vehicle") {
  const product = await ensureProduct(stripe, key);
  const price = await stripe.prices.create({
    product,
    currency: currency.toLowerCase(),
    unit_amount: toMinorUnits(amount, currency),
    recurring: { interval: "month" },
    tax_behavior: "exclusive",
    metadata: { app: "matrixfleet", plan, kind },
  });
  return price.id;
}

/** Old environment-variable price ids (before Matrix HQ). Used once for the original GBP/EUR rows. */
function envPriceId(plan: PlanId, currency: string, extra: boolean) {
  const v = process.env[`STRIPE_PRICE_${plan.toUpperCase()}_${extra ? "EXTRA_VEHICLE_" : ""}${currency}`]?.trim();
  return v?.startsWith("price_") ? v : undefined;
}

/** Built-in price for a plan/currency (what the env-var prices were created at). */
function builtIn(plan: PlanId, currency: Currency) {
  const p = PLANS.find((x) => x.id === plan)!;
  return { price: p.price[currency], extra: p.extraVehiclePrice?.[currency] ?? null };
}

/**
 * Make sure a price row has its Stripe prices, creating them when missing, and save the ids.
 * Returns the row with ids filled. Throws on Stripe errors (callers decide how to report).
 */
export async function ensureStripePrices(row: PriceRow, stripe: Stripe): Promise<PriceRow> {
  const patch: Partial<PriceRow> = {};
  const orig = builtIn(row.plan, row.currency);
  if (!row.stripe_price_id) {
    const env = row.price === orig.price ? envPriceId(row.plan, row.currency, false) : undefined;
    patch.stripe_price_id = env ?? (await createStripePrice(stripe, row.plan, row.currency, row.price, row.plan, "base"));
  }
  if (row.plan !== "starter" && row.extra_vehicle_price && !row.stripe_extra_price_id) {
    const env = row.extra_vehicle_price === orig.extra ? envPriceId(row.plan, row.currency, true) : undefined;
    patch.stripe_extra_price_id =
      env ?? (await createStripePrice(stripe, `${row.plan}_extra_vehicle`, row.currency, row.extra_vehicle_price, row.plan, "extra_vehicle"));
  }
  if (Object.keys(patch).length) {
    const { error } = await createAdminClient().from("hl_plan_prices").update(patch).eq("id", row.id);
    if (error) throw error;
  }
  return { ...row, ...patch };
}

/** Which plan (and whether it's the extra-vehicle line) a Stripe price id belongs to — any version, active or not. */
export async function priceInfo(priceId: string | null | undefined): Promise<{ plan: PlanId; extra: boolean } | null> {
  if (!priceId || !/^price_\w+$/.test(priceId)) return null;
  const { data } = await createAdminClient()
    .from("hl_plan_prices")
    .select("plan, stripe_price_id, stripe_extra_price_id")
    .or(`stripe_price_id.eq.${priceId},stripe_extra_price_id.eq.${priceId}`)
    .limit(1)
    .maybeSingle<{ plan: PlanId; stripe_price_id: string | null; stripe_extra_price_id: string | null }>();
  if (data) return { plan: data.plan, extra: data.stripe_extra_price_id === priceId };
  // prices created from the old env vars before Matrix HQ existed
  for (const p of PLANS) {
    for (const c of PRICE_CURRENCIES) {
      if (envPriceId(p.id, c, false) === priceId) return { plan: p.id, extra: false };
      if (envPriceId(p.id, c, true) === priceId) return { plan: p.id, extra: true };
    }
  }
  return null;
}
