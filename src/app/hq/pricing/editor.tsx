"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, RotateCcw, Save } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/utils";
import { savePrices, type PriceChange } from "./actions";

export type EditorRow = {
  currency: string;
  plans: Record<string, { price: number | null; extra: number | null; stripeReady: boolean }>;
};
type PlanCol = { id: string; name: string; hasExtra: boolean; included: number };

const key = (plan: string, cur: string, field: "price" | "extra") => `${plan}:${cur}:${field}`;

export function PriceEditor({ rows, plans, billing }: { rows: EditorRow[]; plans: PlanCol[]; billing: boolean }) {
  const router = useRouter();
  const original = React.useMemo(() => {
    const m: Record<string, string> = {};
    for (const r of rows)
      for (const p of plans) {
        m[key(p.id, r.currency, "price")] = r.plans[p.id]?.price?.toString() ?? "";
        if (p.hasExtra) m[key(p.id, r.currency, "extra")] = r.plans[p.id]?.extra?.toString() ?? "";
      }
    return m;
  }, [rows, plans]);
  const [values, setValues] = React.useState(original);
  const [pending, start] = React.useTransition();
  const [result, setResult] = React.useState<{ ok?: number; error?: string; stripeErrors?: string[] } | null>(null);

  const changed = Object.keys(values).filter((k) => values[k].trim() !== original[k]);
  const changes: PriceChange[] = [];
  for (const r of rows)
    for (const p of plans) {
      const pk = key(p.id, r.currency, "price");
      const ek = key(p.id, r.currency, "extra");
      if (changed.includes(pk) || (p.hasExtra && changed.includes(ek)))
        changes.push({ plan: p.id, currency: r.currency, price: Number(values[pk]), extra: p.hasExtra ? Number(values[ek]) : null });
    }

  const save = () => {
    const lines = changes.map((c) => `${c.plan} ${c.currency}: ${c.price}${c.extra != null ? ` (+${c.extra}/vehicle)` : ""}`).join("\n");
    if (!window.confirm(`Save ${changes.length} price change${changes.length === 1 ? "" : "s"}?\n\n${lines}\n\nNew sign-ups pay the new price; existing customers keep theirs.`)) return;
    start(async () => {
      const res = await savePrices(changes);
      setResult(res);
      if (!res.error) router.refresh();
    });
  };

  const input = (k: string, label: string) => (
    <input
      aria-label={label}
      inputMode="decimal"
      value={values[k] ?? ""}
      onChange={(e) => {
        setResult(null);
        setValues((v) => ({ ...v, [k]: e.target.value.replace(",", ".") }));
      }}
      className={cn(
        "h-8 w-24 rounded-md bg-card px-2 text-right text-sm tabular-nums ring-1 focus:outline-none focus:ring-2 focus:ring-brand-400",
        values[k]?.trim() !== original[k] ? "bg-amber-50 ring-amber-300 dark:bg-amber-500/10" : "ring-slate-200",
      )}
    />
  );

  return (
    <Card className="overflow-hidden">
      <div className="sticky top-14 z-10 flex flex-wrap items-center gap-3 border-b border-slate-100 bg-card px-6 py-3">
        <div className="text-sm text-slate-600">
          {changes.length ? (
            <span className="font-medium text-amber-700">{changes.length} unsaved change{changes.length === 1 ? "" : "s"}</span>
          ) : (
            "Edit any price, then save."
          )}
          {!billing && <span className="ml-2 text-xs text-slate-400">(Stripe is not configured here, so no Stripe prices are created.)</span>}
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" size="sm" disabled={!changes.length || pending} onClick={() => setValues(original)}>
            <RotateCcw className="h-4 w-4" /> Undo
          </Button>
          <Button size="sm" disabled={!changes.length || pending} onClick={save}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save changes
          </Button>
        </div>
      </div>
      {result && (
        <div className={cn("px-6 py-3 text-sm", result.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800")}>
          {result.error ?? `Saved ${result.ok} change${result.ok === 1 ? "" : "s"}. The website shows the new prices now.`}
          {result.stripeErrors?.map((e) => (
            <div key={e} className="mt-1 text-amber-800">
              Stripe: {e} — it will be retried automatically at the next checkout.
            </div>
          ))}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3 text-left">Currency</th>
              {plans.map((p) => (
                <th key={p.id} className="px-4 py-3 text-left" colSpan={p.hasExtra ? 2 : 1}>
                  {p.name}
                  <span className="ml-1 font-normal normal-case text-slate-400">
                    {p.hasExtra ? `(${p.included} vehicles incl. · extra / vehicle)` : `(up to ${p.included} vehicles)`}
                  </span>
                </th>
              ))}
              <th className="px-4 py-3 text-left">Stripe</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const ready = plans.every((p) => r.plans[p.id]?.stripeReady);
              return (
                <tr key={r.currency} className="hover:bg-brand-50/30">
                  <td className="px-4 py-2 font-semibold">{r.currency}</td>
                  {plans.map((p) => (
                    <React.Fragment key={p.id}>
                      <td className="px-4 py-2">{input(key(p.id, r.currency, "price"), `${p.name} ${r.currency} monthly price`)}</td>
                      {p.hasExtra && <td className="py-2 pr-4">{input(key(p.id, r.currency, "extra"), `${p.name} ${r.currency} extra vehicle price`)}</td>}
                    </React.Fragment>
                  ))}
                  <td className="px-4 py-2 text-xs">
                    {ready ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> ready
                      </span>
                    ) : (
                      <span className="text-slate-400" title="The Stripe price is created automatically on save or at the first checkout">
                        created on first use
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
