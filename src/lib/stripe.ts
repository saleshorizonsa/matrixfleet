import "server-only";
import Stripe from "stripe";
import { PLANS, extraVehicles, type Plan } from "@/lib/plans";
import { activePrice, ensureStripePrices, priceInfo } from "@/lib/price-book";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";

let _stripe: Stripe | null = null;

/** True when Stripe keys are configured. Billing UI shows a "not configured" state otherwise. */
export function billingConfigured() {
  return !!process.env.STRIPE_SECRET_KEY;
}

/** Lazily created Stripe client (never instantiated at build time). Throws if not configured. */
export function getStripe(): Stripe {
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    _stripe = new Stripe(key, { appInfo: { name: "MatrixFleet", url: process.env.NEXT_PUBLIC_APP_URL || "https://matrixinfotech.co.uk" } });
  }
  return _stripe;
}

/** True when the price id is a per-extra-vehicle price (any plan, currency or price version). */
export async function isExtraVehiclePrice(priceId: string | null | undefined) {
  return (await priceInfo(priceId))?.extra ?? false;
}

/** The plan of a subscription, looking past the extra-vehicle line item. */
export async function planFromSubscription(sub: Stripe.Subscription): Promise<Plan["id"] | null> {
  for (const item of sub.items.data) {
    const info = await priceInfo(item.price?.id);
    if (info && !info.extra) return info.plan;
  }
  return null;
}

/**
 * Keep the "extra vehicles" line on a Growth or Pro subscription equal to the fleet size above the
 * included vehicles. Adds, updates or removes the line item; Stripe prorates the difference.
 * A subscriber keeps the extra-vehicle price they signed up at (only the quantity changes); the line
 * moves to the current price only when the plan itself changes (Growth → Pro).
 * Safe to call any time: it does nothing when billing is off, there is no paid subscription,
 * or the line is already right. Never throws.
 */
export async function syncExtraVehicles(orgId: string): Promise<{ extra: number; changed: boolean } | null> {
  if (!billingConfigured()) return null;
  try {
    const admin = createAdminClient();
    const { data: org } = await admin
      .from("hl_organizations")
      .select("plan, currency, stripe_subscription_id")
      .eq("id", orgId)
      .maybeSingle<{ plan: string; currency: string; stripe_subscription_id: string | null }>();
    if (!org?.stripe_subscription_id) return null;

    const plan = PLANS.find((p) => p.id === org.plan);
    const { count } = await admin.from("hl_vehicles").select("id", { count: "exact", head: true }).eq("org_id", orgId);
    const extra = plan ? extraVehicles(plan, count ?? 0) : 0;

    const stripe = getStripe();
    const sub = await stripe.subscriptions.retrieve(org.stripe_subscription_id);
    if (["canceled", "incomplete_expired"].includes(sub.status)) return null;
    let item: Stripe.SubscriptionItem | undefined;
    let itemPlan: string | null = null;
    for (const i of sub.items.data) {
      const info = await priceInfo(i.price?.id);
      if (info?.extra) {
        item = i;
        itemPlan = info.plan;
        break;
      }
    }

    if (extra > 0 && item && itemPlan === plan?.id) {
      // same plan: keep the subscriber's price, only correct the quantity
      if (item.quantity === extra) return { extra, changed: false };
      await stripe.subscriptionItems.update(item.id, { quantity: extra });
      return { extra, changed: true };
    }
    if (extra === 0) {
      if (!item) return { extra, changed: false };
      await stripe.subscriptionItems.del(item.id);
      return { extra, changed: true };
    }

    // new line, or the plan changed: use today's extra-vehicle price in the subscription's own currency
    const row = plan ? await activePrice(plan.id, sub.currency.toUpperCase()) : null;
    const extraPrice = row ? (await ensureStripePrices(row, stripe)).stripe_extra_price_id : null;
    if (!extraPrice) {
      console.error(`[billing] no extra-vehicle price for ${plan?.id} in ${sub.currency}; extra vehicles are not billed`);
      return { extra, changed: false };
    }
    if (item) await stripe.subscriptionItems.update(item.id, { price: extraPrice, quantity: extra });
    else await stripe.subscriptionItems.create({ subscription: sub.id, price: extraPrice, quantity: extra });
    return { extra, changed: true };
  } catch (err) {
    logError("[billing] syncExtraVehicles failed", err);
    return null;
  }
}
