import Link from "next/link";
import { AlertTriangle, Building2, CreditCard, Hourglass } from "lucide-react";
import { Card, CardBody, CardHeader, PageHeader, Stat } from "@/components/ui";
import { loadCustomers } from "@/lib/hq";
import { AlertBadge, fmtDate } from "./ui";

export const metadata = { title: { absolute: "Overview · Matrix HQ" } };

const RANK = { danger: 0, warning: 1, info: 2 } as const;

export default async function HqOverview() {
  const customers = await loadCustomers();
  const trials = customers.filter((c) => c.plan === "trial");
  const paying = customers.filter((c) => c.plan !== "trial" && ["active", "trialing", "past_due"].includes(c.subscription_status));
  const alerts = customers
    .flatMap((c) => c.alerts.map((a) => ({ ...a, customer: c })))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || (a.at ?? "").localeCompare(b.at ?? ""));
  const problems = alerts.filter((a) => a.level !== "info").length;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Matrix HQ" title="Overview" description="All MatrixFleet customers, renewals and anything that needs attention." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Companies" value={customers.length} icon={<Building2 />} />
        <Stat label="On free trial" value={trials.length} icon={<Hourglass />} tone="sky" />
        <Stat label="Paying" value={paying.length} icon={<CreditCard />} tone="green" />
        <Stat label="Need attention" value={problems} icon={<AlertTriangle />} tone={problems ? "red" : "green"} />
      </div>

      <Card>
        <CardHeader title="Alerts" description="Failed payments, cancellations, trials ending or ended, and renewals in the next 7 days." />
        <CardBody className="p-0">
          {alerts.length === 0 ? (
            <p className="px-6 py-8 text-sm text-slate-500">Nothing needs attention right now.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {alerts.map((a, i) => (
                <li key={i} className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm">
                  <AlertBadge alert={a} />
                  <Link href={`/hq/customers?q=${encodeURIComponent(a.customer.name)}`} className="font-medium text-slate-900 hover:underline">
                    {a.customer.name}
                  </Link>
                  <span className="text-slate-500">
                    {a.customer.country} · {a.customer.email ?? "no email"}
                  </span>
                  {a.at && <span className="ml-auto text-xs text-slate-400">{fmtDate(a.at)}</span>}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
