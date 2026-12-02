import { Card, CardBody, CardHeader, PageHeader, Table, TBody, THead, TR } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { PLANS, PRICE_CURRENCIES } from "@/lib/plans";
import { priceLabel } from "@/lib/market";
import { billingConfigured } from "@/lib/stripe";
import { userEmails } from "@/lib/hq";
import type { PriceRow } from "@/lib/price-book";
import { PriceEditor, type EditorRow } from "./editor";
import { fmtDateTime } from "../ui";

export const metadata = { title: "Pricing" };

export default async function HqPricing() {
  const admin = createAdminClient();
  const { data, error } = await admin.from("hl_plan_prices").select("*").order("created_at", { ascending: true });
  if (error) throw error;
  const rows = (data ?? []).map((r) => ({
    ...r,
    price: Number(r.price),
    extra_vehicle_price: r.extra_vehicle_price == null ? null : Number(r.extra_vehicle_price),
  })) as PriceRow[];

  const active = rows.filter((r) => r.active);
  const editor: EditorRow[] = PRICE_CURRENCIES.map((cur) => ({
    currency: cur,
    plans: Object.fromEntries(
      PLANS.map((p) => {
        const r = active.find((x) => x.plan === p.id && x.currency === cur);
        return [
          p.id,
          {
            price: r?.price ?? null,
            extra: r?.extra_vehicle_price ?? null,
            stripeReady: !!r?.stripe_price_id && (p.id === "starter" || !!r?.stripe_extra_price_id),
          },
        ];
      }),
    ),
  }));

  // history: every price version that replaced an earlier one, newest first
  const changes = rows
    .filter((r) => r.created_by)
    .map((r) => {
      const prev = rows
        .filter((x) => x.plan === r.plan && x.currency === r.currency && x.created_at < r.created_at)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      return { r, prev };
    })
    .reverse()
    .slice(0, 200);
  const emails = await userEmails(changes.map((c) => c.r.created_by!));
  const planName = (id: string) => PLANS.find((p) => p.id === id)?.name ?? id;
  const fmt = (n: number | null | undefined, cur: string) => (n == null ? "—" : priceLabel(n, cur, "en-GB"));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Matrix HQ"
        title="Pricing"
        description="Monthly prices excl. VAT, per currency. Changes show on the website straight away and apply to new subscriptions; existing customers keep the price they signed up at."
      />
      <PriceEditor rows={editor} plans={PLANS.map((p) => ({ id: p.id, name: p.name, hasExtra: !!p.extraVehiclePrice, included: p.includedVehicles }))} billing={billingConfigured()} />

      <Card>
        <CardHeader title="Price change history" description="Every change, who made it and when. The first price list was loaded when Matrix HQ was set up." />
        <CardBody className="p-0">
          {changes.length === 0 ? (
            <p className="px-6 py-8 text-sm text-slate-500">No price changes yet.</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <th>When</th>
                  <th>Plan</th>
                  <th>Currency</th>
                  <th>Price</th>
                  <th>Extra vehicle</th>
                  <th>By</th>
                </tr>
              </THead>
              <TBody>
                {changes.map(({ r, prev }) => (
                  <TR key={r.id}>
                    <td className="whitespace-nowrap text-slate-500">{fmtDateTime(r.created_at)}</td>
                    <td className="font-medium">{planName(r.plan)}</td>
                    <td>{r.currency}</td>
                    <td className="whitespace-nowrap">
                      <span className="text-slate-400 line-through">{fmt(prev?.price, r.currency)}</span> → <span className="font-semibold">{fmt(r.price, r.currency)}</span>
                    </td>
                    <td className="whitespace-nowrap">
                      {r.plan === "starter" ? (
                        "—"
                      ) : (
                        <>
                          <span className="text-slate-400 line-through">{fmt(prev?.extra_vehicle_price, r.currency)}</span> →{" "}
                          <span className="font-semibold">{fmt(r.extra_vehicle_price, r.currency)}</span>
                        </>
                      )}
                    </td>
                    <td className="text-slate-500">{emails.get(r.created_by!) ?? "—"}</td>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
