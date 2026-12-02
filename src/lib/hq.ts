import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Matrix HQ: every customer company with its subscription state, renewal date and alerts. Service role. */

export type HqCustomer = {
  id: string;
  name: string;
  country: string;
  currency: string;
  email: string | null;
  plan: string;
  subscription_status: string;
  trial_ends_at: string;
  current_period_end: string | null;
  stripe_subscription_id: string | null;
  created_at: string;
  vehicles: number;
  users: number;
  renewal: string | null;
  /** days until the renewal date (negative = in the past) */
  renewsInDays: number | null;
  alerts: HqAlert[];
};
export type HqAlert = { level: "danger" | "warning" | "info"; kind: string; text: string; at?: string };

const DAY = 86_400_000;
const days = (iso: string, now: number) => Math.ceil((new Date(iso).getTime() - now) / DAY);

export function alertsFor(o: Omit<HqCustomer, "alerts" | "renewal" | "renewsInDays">, now = Date.now()): HqAlert[] {
  const out: HqAlert[] = [];
  if (o.plan === "trial") {
    const d = days(o.trial_ends_at, now);
    if (d < 0) out.push({ level: "warning", kind: "trial_expired", text: `Trial ended ${-d} day${d === -1 ? "" : "s"} ago, not subscribed`, at: o.trial_ends_at });
    else if (d <= 3) out.push({ level: "warning", kind: "trial_ending", text: d === 0 ? "Trial ends today" : `Trial ends in ${d} day${d === 1 ? "" : "s"}`, at: o.trial_ends_at });
    return out;
  }
  if (o.subscription_status === "past_due" || o.subscription_status === "unpaid")
    out.push({ level: "danger", kind: "payment_failed", text: "Payment failed — card needs updating" });
  if (o.subscription_status === "canceled" || o.subscription_status === "incomplete_expired")
    out.push({ level: "danger", kind: "cancelled", text: "Subscription cancelled" });
  if (o.subscription_status === "incomplete") out.push({ level: "warning", kind: "incomplete", text: "Checkout started but first payment not completed" });
  if (o.current_period_end && ["active", "trialing", "past_due"].includes(o.subscription_status)) {
    const d = days(o.current_period_end, now);
    if (d >= 0 && d <= 7) out.push({ level: "info", kind: "renewal", text: d === 0 ? "Renews today" : `Renews in ${d} day${d === 1 ? "" : "s"}`, at: o.current_period_end });
  }
  return out;
}

export async function loadCustomers(): Promise<HqCustomer[]> {
  const admin = createAdminClient();
  const [orgs, vehicles, members] = await Promise.all([
    admin
      .from("hl_organizations")
      .select("id, name, country, currency, email, plan, subscription_status, trial_ends_at, current_period_end, stripe_subscription_id, created_at")
      .order("created_at", { ascending: false }),
    admin.from("hl_vehicles").select("org_id"),
    admin.from("hl_memberships").select("org_id"),
  ]);
  if (orgs.error) throw orgs.error;
  const count = (rows: { org_id: string }[] | null) => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r.org_id, (m.get(r.org_id) ?? 0) + 1);
    return m;
  };
  const v = count(vehicles.data);
  const u = count(members.data);
  const now = Date.now();
  return (orgs.data ?? []).map((o) => {
    const base = { ...o, vehicles: v.get(o.id) ?? 0, users: u.get(o.id) ?? 0 } as Omit<HqCustomer, "alerts" | "renewal" | "renewsInDays">;
    const renewal = o.plan === "trial" ? o.trial_ends_at : o.current_period_end;
    return { ...base, renewal, renewsInDays: renewal ? days(renewal, now) : null, alerts: alertsFor(base, now) };
  });
}

/** Emails of the given users (for "changed by" in price history). */
export async function userEmails(ids: string[]) {
  const admin = createAdminClient();
  const out = new Map<string, string>();
  await Promise.all(
    [...new Set(ids.filter(Boolean))].map(async (id) => {
      const { data } = await admin.auth.admin.getUserById(id);
      if (data.user?.email) out.set(id, data.user.email);
    }),
  );
  return out;
}
