import { AlertTriangle, BellRing, CalendarClock } from "lucide-react";
import { Badge } from "@/components/ui";
import type { HqAlert } from "@/lib/hq";

export const fmtDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Europe/London" }).format(new Date(iso)) : "—";

export const fmtDateTime = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" }).format(new Date(iso)) : "—";

export function AlertBadge({ alert }: { alert: HqAlert }) {
  const tone = alert.level === "danger" ? "red" : alert.level === "warning" ? "amber" : "sky";
  const Icon = alert.level === "danger" ? AlertTriangle : alert.level === "warning" ? BellRing : CalendarClock;
  return (
    <Badge tone={tone}>
      <Icon className="h-3 w-3" /> {alert.text}
    </Badge>
  );
}

const STATUS_TONE: Record<string, "green" | "amber" | "red" | "slate" | "brand"> = {
  active: "green",
  trialing: "brand",
  past_due: "red",
  unpaid: "red",
  canceled: "slate",
  incomplete: "amber",
  incomplete_expired: "slate",
};

export function PlanBadge({ plan, status }: { plan: string; status: string }) {
  if (plan === "trial") return <Badge tone="brand">Trial</Badge>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Badge tone="violet" className="capitalize">{plan}</Badge>
      <Badge tone={STATUS_TONE[status] ?? "slate"}>{status.replace("_", " ")}</Badge>
    </span>
  );
}
