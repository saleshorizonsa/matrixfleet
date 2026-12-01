import "server-only";
import type { AppContext } from "@/lib/auth";
import type { ContainerMove, LegInfo, LegKind } from "@/lib/containers";

export interface LegRow extends LegInfo {
  container_move_id: string;
  reference: string;
  scheduled_date: string | null;
  pickup_name: string | null;
  pickup_city: string | null;
  delivery_name: string | null;
  delivery_city: string | null;
  driver_id: string | null;
  vehicle_id: string | null;
  price_net: number | null;
  driver: { full_name: string; colour: string } | null;
  vehicle: { registration: string } | null;
  leg_kind: LegKind | null;
}

/** Moves (optionally one) with their legs and the "arrived at delivery" times used for waiting time. */
export async function loadMoves(ctx: AppContext, opts: { id?: string; limit?: number } = {}) {
  let q = ctx.supabase.from("hl_container_moves").select("*, customer:hl_customers(id, name)").eq("org_id", ctx.org.id).order("created_at", { ascending: false });
  if (opts.id) q = q.eq("id", opts.id);
  else q = q.limit(opts.limit ?? 300);
  const { data: moves } = await q.returns<(ContainerMove & { customer: { id: string; name: string } | null })[]>();
  const ids = (moves ?? []).map((m) => m.id);
  if (!ids.length) return [];
  const { data: legs } = await ctx.supabase
    .from("hl_jobs")
    .select(
      "id, reference, container_move_id, leg_seq, leg_kind, status, scheduled_date, picked_up_at, delivered_at, pickup_name, pickup_city, delivery_name, delivery_city, driver_id, vehicle_id, price_net, driver:hl_drivers(full_name, colour), vehicle:hl_vehicles(registration)",
    )
    .in("container_move_id", ids)
    .order("leg_seq")
    .returns<LegRow[]>();
  const legIds = (legs ?? []).map((l) => l.id);
  const { data: events } = legIds.length
    ? await ctx.supabase.from("hl_job_events").select("job_id, created_at").eq("kind", "arrived_delivery").in("job_id", legIds).order("created_at")
    : { data: [] as { job_id: string; created_at: string }[] };
  const arrived = new Map<string, string>();
  for (const e of events ?? []) arrived.set(e.job_id, e.created_at);
  return (moves ?? []).map((m) => ({
    move: m,
    legs: (legs ?? []).filter((l) => l.container_move_id === m.id).map((l) => ({ ...l, arrived_delivery_at: arrived.get(l.id) ?? null })),
  }));
}

/** planned / active / completed, from the legs (cancelled stays cancelled). */
export function effectiveStatus(move: ContainerMove, legs: LegInfo[]): ContainerMove["status"] {
  if (move.status === "cancelled") return "cancelled";
  const open = legs.filter((l) => l.status !== "cancelled");
  if (open.length && open.every((l) => l.status === "delivered" || l.status === "invoiced")) return "completed";
  if (open.some((l) => l.picked_up_at || l.status === "in_transit" || l.status === "delivered")) return "active";
  return "planned";
}
