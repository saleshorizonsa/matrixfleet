import { NextResponse, type NextRequest } from "next/server";
import { getContext, ADMIN_ROLES } from "@/lib/auth";
import { PLANS, extraVehicles, priceCurrency } from "@/lib/plans";
import { activePrice, ensureStripePrices } from "@/lib/price-book";
import { billingConfigured, getStripe } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { APP_URL } from "@/lib/utils";
import { logError } from "@/lib/safe-log";

export async function POST(request: NextRequest) {
  const ctx = await getContext();
  const back = new URL("/app/settings/billing", APP_URL);
  if (!ADMIN_ROLES.includes(ctx.membership.role)) {
    back.searchParams.set("error", "forbidden");
    return NextResponse.redirect(back, { status: 303 });
  }
  if (!billingConfigured()) {
    back.searchParams.set("error", "not_configured");
    return NextResponse.redirect(back, { status: 303 });
  }

  const form = await request.formData();
  const planId = String(form.get("plan") ?? "");
  const plan = PLANS.find((p) => p.id === planId);
  // customers are billed in their own currency, at today's price from Matrix HQ
  const row = plan ? await activePrice(plan.id, priceCurrency(ctx.org.currency)) : null;
  if (!plan || !row) {
    back.searchParams.set("error", "price_missing");
    return NextResponse.redirect(back, { status: 303 });
  }

  // Growth and Pro bill each vehicle above the included ones; charge for the current fleet from day one.
  const { count: vehicleCount } = await ctx.supabase.from("hl_vehicles").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id);
  const extra = extraVehicles(plan, vehicleCount ?? 0);

  try {
  const stripe = getStripe();
  const priced = await ensureStripePrices(row, stripe);
  if (extra > 0 && !priced.stripe_extra_price_id) {
    back.searchParams.set("error", "price_missing");
    return NextResponse.redirect(back, { status: 303 });
  }
  const lineItems = [{ price: priced.stripe_price_id!, quantity: 1 }, ...(extra > 0 ? [{ price: priced.stripe_extra_price_id!, quantity: extra }] : [])];
  let customerId = ctx.org.stripe_customer_id;
  if (!customerId) {
    const customer = await stripe.customers.create({
      name: ctx.org.legal_name || ctx.org.name,
      email: ctx.org.email || ctx.user.email,
      metadata: { org_id: ctx.org.id },
      preferred_locales: [ctx.org.locale],
    });
    customerId = customer.id;
    // write with service role: only owners/admins reach here, but stripe ids must not be user-editable later
    await createAdminClient().from("hl_organizations").update({ stripe_customer_id: customerId }).eq("id", ctx.org.id);
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: ctx.org.id,
    line_items: lineItems,
    automatic_tax: { enabled: true },
    tax_id_collection: { enabled: true },
    customer_update: { address: "auto", name: "auto" },
    billing_address_collection: "required",
    allow_promotion_codes: true,
    subscription_data: { metadata: { org_id: ctx.org.id, plan: plan.id } },
    metadata: { org_id: ctx.org.id, plan: plan.id },
    success_url: `${APP_URL}/app/settings/billing?success=1`,
    cancel_url: `${APP_URL}/app/settings/billing?canceled=1`,
  });

  await audit(ctx, "billing.checkout_started", "organization", ctx.org.id, { plan: plan.id, extra_vehicles: extra });
  return NextResponse.redirect(session.url!, { status: 303 });
  } catch (err) {
    // never show a 500 to the customer: log the Stripe error and go back with a readable message
    logError("[billing] checkout failed", err);
    await audit(ctx, "billing.checkout_failed", "organization", ctx.org.id, {
      plan: plan.id,
      error_type: (err as { type?: string })?.type ?? "unknown",
      error_code: (err as { code?: string })?.code ?? null,
    });
    back.searchParams.set("error", "stripe_error");
    return NextResponse.redirect(back, { status: 303 });
  }
}
