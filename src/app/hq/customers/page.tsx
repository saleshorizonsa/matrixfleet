import Link from "next/link";
import { Card, PageHeader, Table, TBody, THead, TR } from "@/components/ui";
import { loadCustomers } from "@/lib/hq";
import { cn } from "@/lib/utils";
import { AlertBadge, PlanBadge, fmtDate } from "../ui";

export const metadata = { title: "Customers" };

const FILTERS = [
  { id: "all", label: "All" },
  { id: "alerts", label: "Need attention" },
  { id: "trial", label: "Trials" },
  { id: "paying", label: "Paying" },
  { id: "renewing", label: "Renewing in 30 days" },
] as const;

export default async function HqCustomers({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().toLowerCase();
  const f = FILTERS.some((x) => x.id === sp.f) ? sp.f! : "all";
  const all = await loadCustomers();
  const rows = all.filter((c) => {
    if (q && !`${c.name} ${c.email ?? ""} ${c.country}`.toLowerCase().includes(q)) return false;
    if (f === "alerts") return c.alerts.some((a) => a.level !== "info");
    if (f === "trial") return c.plan === "trial";
    if (f === "paying") return c.plan !== "trial" && ["active", "trialing", "past_due"].includes(c.subscription_status);
    if (f === "renewing") return c.renewsInDays != null && c.renewsInDays >= 0 && c.renewsInDays <= 30;
    return true;
  });

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Matrix HQ" title="Customers" description={`${all.length} companies. Renewal = next billing date, or trial end for trials.`} />
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((x) => (
          <Link
            key={x.id}
            href={`/hq/customers?f=${x.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
            className={cn(
              "rounded-full px-3 py-1.5 text-sm font-medium ring-1",
              f === x.id ? "bg-ink-900 text-white ring-ink-900" : "bg-card text-slate-600 ring-slate-200 hover:bg-slate-50",
            )}
          >
            {x.label}
          </Link>
        ))}
        <form className="ml-auto" action="/hq/customers">
          <input type="hidden" name="f" value={f} />
          <input
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder="Search name, email, country"
            className="h-9 w-64 rounded-lg bg-card px-3 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-brand-400"
          />
        </form>
      </div>
      <Card className="overflow-hidden">
        <Table>
          <THead>
            <tr>
              <th>Company</th>
              <th>Plan</th>
              <th>Renewal</th>
              <th className="text-right">Vehicles</th>
              <th className="text-right">Users</th>
              <th>Signed up</th>
              <th>Alerts</th>
            </tr>
          </THead>
          <TBody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500">
                  No companies match.
                </td>
              </tr>
            )}
            {rows.map((c) => (
              <TR key={c.id}>
                <td>
                  <div className="font-medium text-slate-900">{c.name}</div>
                  <div className="text-xs text-slate-500">
                    {c.country} · {c.currency} · {c.email ?? "no email"}
                  </div>
                </td>
                <td>
                  <PlanBadge plan={c.plan} status={c.subscription_status} />
                </td>
                <td className="whitespace-nowrap">{fmtDate(c.renewal)}</td>
                <td className="text-right tabular-nums">{c.vehicles}</td>
                <td className="text-right tabular-nums">{c.users}</td>
                <td className="whitespace-nowrap text-slate-500">{fmtDate(c.created_at)}</td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {c.alerts.map((a, i) => (
                      <AlertBadge key={i} alert={a} />
                    ))}
                  </div>
                </td>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
