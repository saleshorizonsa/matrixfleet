import type { Organization, PlanId } from "./types";

/** Currencies with a fixed price list (every currency a company can use in MatrixFleet). */
export const PRICE_CURRENCIES = ["GBP", "EUR", "PLN", "SEK", "DKK", "CZK", "HUF", "RON", "NOK", "CHF", "SAR", "AED", "BHD", "OMR", "QAR", "KWD"] as const;
export type Currency = (typeof PRICE_CURRENCIES)[number];

export function isPriceCurrency(c: string | null | undefined): c is Currency {
  return !!c && (PRICE_CURRENCIES as readonly string[]).includes(c);
}

/** Currency the price list is shown in: the company's own currency when we have prices for it, else EUR. */
export function priceCurrency(currency: string | null | undefined): Currency {
  return isPriceCurrency(currency) ? currency : "EUR";
}

export interface Plan {
  id: Exclude<PlanId, "trial">;
  name: string;
  /** Monthly base price, excl. VAT. */
  price: Record<Currency, number>;
  /** Vehicles covered by the base price. */
  includedVehicles: number;
  /** Price per vehicle above `includedVehicles`, per month. null = no extras (upgrade instead). */
  extraVehiclePrice: Record<Currency, number> | null;
  users: number; // Infinity = unlimited
  features: string[]; // i18n keys in the "billing" namespace
  highlight?: boolean;
}

export const PLANS: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    // prettier-ignore
    price: { GBP: 39, EUR: 45, PLN: 189, SEK: 499, DKK: 339, CZK: 1129, HUF: 17900, RON: 229, NOK: 529, CHF: 42, SAR: 189, AED: 179, BHD: 19, OMR: 19, QAR: 179, KWD: 15 },
    includedVehicles: 3,
    extraVehiclePrice: null,
    users: 3,
    features: ["f_jobs", "f_driverApp", "f_pod", "f_invoicing", "f_tracking"],
  },
  {
    id: "growth",
    name: "Growth",
    // prettier-ignore
    price: { GBP: 119, EUR: 139, PLN: 589, SEK: 1549, DKK: 1039, CZK: 3479, HUF: 55900, RON: 699, NOK: 1619, CHF: 129, SAR: 569, AED: 559, BHD: 57, OMR: 59, QAR: 549, KWD: 47 },
    includedVehicles: 10,
    // prettier-ignore
    extraVehiclePrice: { GBP: 9, EUR: 10, PLN: 45, SEK: 109, DKK: 75, CZK: 249, HUF: 3990, RON: 49, NOK: 119, CHF: 9, SAR: 39, AED: 39, BHD: 4, OMR: 4, QAR: 39, KWD: 3.5 },
    users: 10,
    features: ["f_everythingStarter", "f_dispatch", "f_liveMap", "f_compliance", "f_cmr", "f_reports"],
    highlight: true,
  },
  {
    id: "pro",
    name: "Pro",
    // prettier-ignore
    price: { GBP: 279, EUR: 325, PLN: 1379, SEK: 3599, DKK: 2429, CZK: 8129, HUF: 129900, RON: 1629, NOK: 3779, CHF: 305, SAR: 1339, AED: 1299, BHD: 135, OMR: 137, QAR: 1289, KWD: 109 },
    includedVehicles: 30,
    // prettier-ignore
    extraVehiclePrice: { GBP: 7, EUR: 8, PLN: 35, SEK: 89, DKK: 59, CZK: 199, HUF: 3190, RON: 39, NOK: 95, CHF: 7, SAR: 32, AED: 32, BHD: 3.5, OMR: 3.5, QAR: 32, KWD: 3 },
    users: Infinity,
    features: ["f_everythingGrowth", "f_audit", "f_priority", "f_api"],
  },
];

export const TRIAL_DAYS = 14;
/** Vehicle cap during the free trial (trials get Growth features, but nothing is billed yet). */
export const TRIAL_MAX_VEHICLES = 30;

/**
 * Currency a company is billed in (server only — reads the Stripe price env vars). Its own currency once
 * the Stripe prices for it are configured (STRIPE_PRICE_STARTER_<CUR> etc.), otherwise GBP for GBP and
 * EUR for everything else, as before.
 */
export function billingCurrency(currency: string): Currency {
  if (currency === "GBP") return "GBP";
  if (isPriceCurrency(currency) && PLANS.every((p) => envValue(`STRIPE_PRICE_${p.id.toUpperCase()}_${currency}`)?.startsWith("price_"))) return currency;
  return "EUR";
}

/** Most vehicles a plan allows (Infinity when extra vehicles are billed instead of blocked). */
export function maxVehicles(plan: Plan) {
  return plan.extraVehiclePrice ? Infinity : plan.includedVehicles;
}

/** Vehicles billed on top of the base price. */
export function extraVehicles(plan: Plan, vehicleCount: number) {
  return plan.extraVehiclePrice ? Math.max(0, vehicleCount - plan.includedVehicles) : 0;
}

/** Monthly cost (excl. VAT) for a fleet on a plan. */
export function monthlyCost(plan: Plan, vehicleCount: number, currency: string) {
  const cur = priceCurrency(currency);
  return plan.price[cur] + extraVehicles(plan, vehicleCount) * (plan.extraVehiclePrice?.[cur] ?? 0);
}

/** Cheapest plan for a fleet of this size (e.g. Pro beats Growth with extras from ~28 vehicles). */
export function planForFleet(vehicleCount: number, currency = "GBP"): Plan {
  const fits = PLANS.filter((p) => vehicleCount <= maxVehicles(p));
  return fits.reduce((best, p) => (monthlyCost(p, vehicleCount, currency) < monthlyCost(best, vehicleCount, currency) ? p : best), fits[0]);
}

/** Limits that apply right now. A trial gets Growth features and users, capped at TRIAL_MAX_VEHICLES vehicles. */
export function limitsFor(org: Pick<Organization, "plan">) {
  const trial = org.plan === "trial";
  const plan = PLANS.find((p) => p.id === (trial ? "growth" : org.plan))!;
  return {
    vehicles: trial ? TRIAL_MAX_VEHICLES : maxVehicles(plan),
    includedVehicles: plan.includedVehicles,
    users: plan.users,
    plan,
    trial,
  };
}

export function isSubscriptionActive(org: Pick<Organization, "plan" | "subscription_status" | "trial_ends_at">) {
  if (org.plan === "trial") return new Date(org.trial_ends_at) > new Date();
  return ["active", "trialing", "past_due"].includes(org.subscription_status);
}

export function trialDaysLeft(org: Pick<Organization, "trial_ends_at">) {
  const ms = new Date(org.trial_ends_at).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

/** Raw env value, trimmed. */
function envValue(name: string) {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
}

/** Only real Stripe price ids count; anything else (e.g. an amount like "£39") is treated as not set. */
function priceIdFromEnv(name: string) {
  const v = envValue(name);
  if (v && !v.startsWith("price_")) {
    console.error(`[billing] ${name} is not a Stripe price id (must start with "price_"); plan disabled`);
    return undefined;
  }
  return v;
}

/** True when a price variable is set but is not a Stripe price id (misconfiguration). */
export function priceEnvInvalid(plan: Plan["id"], currency: string) {
  const v = envValue(`STRIPE_PRICE_${plan.toUpperCase()}_${billingCurrency(currency)}`);
  return !!v && !v.startsWith("price_");
}

/** Stripe price id for a plan's monthly base fee. */
export function stripePriceId(plan: Plan["id"], currency: string) {
  return priceIdFromEnv(`STRIPE_PRICE_${plan.toUpperCase()}_${billingCurrency(currency)}`);
}

/**
 * Stripe price id for one extra vehicle per month on a plan, e.g. STRIPE_PRICE_GROWTH_EXTRA_VEHICLE_GBP.
 * Pass `billedIn` (an existing subscription's currency) to match it exactly — Stripe can't mix currencies.
 */
export function stripeExtraVehiclePriceId(plan: Plan["id"], currency: string, billedIn?: string) {
  const cur = billedIn ? billedIn.toUpperCase() : billingCurrency(currency);
  return priceIdFromEnv(`STRIPE_PRICE_${plan.toUpperCase()}_EXTRA_VEHICLE_${cur}`);
}
