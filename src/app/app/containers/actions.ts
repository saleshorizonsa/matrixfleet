"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOffice } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { num, str } from "@/lib/utils";
import { actionError } from "@/lib/action-error";
import { country } from "@/lib/countries";
import { computeTotals, suggestVatTreatment } from "@/lib/vat";
import { buyerSnapshot, sellerSnapshot } from "@/lib/invoices";
import {
  LOCATION_KINDS, SIZES, TYPES, detention, legLoad, normaliseContainerNo, presetsFor, validateContainerNo,
  type ContainerMove, type Direction, type LegKind, type Location,
} from "@/lib/containers";
import type { Customer, Job, Role } from "@/lib/types";

const EDIT: Role[] = ["owner", "admin", "dispatcher"];
export type MoveFormState = { error?: string } | undefined;

type Place = { name: string | null; address: string | null; city: string | null; postcode: string | null; country: string | null; lat: number | null; lng: number | null };

const fromLocation = (l: Location): Place => ({ name: l.name, address: l.address, city: l.city, postcode: l.postcode, country: l.country, lat: l.lat, lng: l.lng });
const fromCustomer = (c: Customer): Place => ({ name: c.name, address: c.address_line1, city: c.city, postcode: c.postcode, country: c.country, lat: null, lng: null });
const side = (prefix: "pickup" | "delivery", p: Place) => ({
  [`${prefix}_name`]: p.name, [`${prefix}_address`]: p.address, [`${prefix}_city`]: p.city, [`${prefix}_postcode`]: p.postcode,
  [`${prefix}_country`]: p.country?.toUpperCase().slice(0, 2) ?? null, [`${prefix}_lat`]: p.lat, [`${prefix}_lng`]: p.lng,
});

/** "YYYY-MM-DDTHH:mm" typed in the user's browser (UTC offset in minutes, as getTimezoneOffset) → ISO UTC. */
function localToIso(local: string, offsetMin: number | null) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + (offsetMin ?? 0) * 60_000;
  return new Date(utc).toISOString();
}

/* ------------------------------------------------------------------ create / edit a move */

export async function saveMove(_: MoveFormState, fd: FormData): Promise<MoveFormState> {
  const ctx = await requireOffice(EDIT);
  const sb = ctx.supabase;
  const id = str(fd, "id");
  const direction = (str(fd, "direction") ?? "import") as Direction;
  if (!["import", "export", "one_way"].includes(direction)) return { error: "invalid" };

  const containerRaw = str(fd, "container_no");
  const containerNo = containerRaw ? normaliseContainerNo(containerRaw) : null;
  if (containerNo) {
    const check = validateContainerNo(containerNo);
    if (check === "format") return { error: "containerFormat" };
    if (check === "check_digit" && str(fd, "ignore_check_digit") !== "1") return { error: "containerCheckDigit" };
  }
  const size = str(fd, "container_size") ?? "40";
  const type = str(fd, "container_type") ?? "dry";
  if (!SIZES.includes(size as never) || !TYPES.includes(type as never)) return { error: "invalid" };
  const customerId = str(fd, "customer_id");
  if (!customerId) return { error: "noCustomer" };
  const { data: customer } = await sb.from("hl_customers").select("*").eq("id", customerId).eq("org_id", ctx.org.id).maybeSingle<Customer>();
  if (!customer) return { error: "noCustomer" };

  const cutoff = str(fd, "cutoff_at");
  const move = {
    customer_id: customer.id,
    direction,
    container_no: containerNo,
    container_size: size,
    container_type: type,
    seal_no: str(fd, "seal_no")?.toUpperCase() ?? null,
    gross_weight_kg: num(fd, "gross_weight_kg"),
    shipping_line: str(fd, "shipping_line"),
    booking_ref: str(fd, "booking_ref"),
    bl_no: str(fd, "bl_no"),
    vessel: str(fd, "vessel"),
    voyage: str(fd, "voyage"),
    release_no: str(fd, "release_no"),
    cutoff_at: direction === "export" && cutoff ? localToIso(cutoff, num(fd, "tz_offset")) : null,
    port_free_until: direction === "import" ? str(fd, "port_free_until") : null,
    detention_free_hours: Math.max(0, num(fd, "detention_free_hours") ?? 2),
    detention_rate: Math.max(0, num(fd, "detention_rate") ?? 0),
    live_unload: str(fd, "live_unload") !== "0",
    notes: str(fd, "notes"),
  };

  // places for the legs
  const locIds = ["port_location_id", "depot_location_id", "site_location_id", "from_location_id", "to_location_id"].map((k) => str(fd, k)).filter((v): v is string => !!v && v !== "customer");
  const { data: locs } = locIds.length
    ? await sb.from("hl_locations").select("*").in("id", locIds).eq("org_id", ctx.org.id).returns<Location[]>()
    : { data: [] as Location[] };
  const place = (key: string): Place | null => {
    const v = str(fd, key);
    if (v === "customer") return fromCustomer(customer);
    const l = (locs ?? []).find((x) => x.id === v);
    return l ? fromLocation(l) : null;
  };
  const site = place("site_location_id") ?? fromCustomer(customer);
  let plan: { kind: LegKind; from: Place | null; to: Place | null }[];
  if (direction === "import") plan = [{ kind: "port_to_customer", from: place("port_location_id"), to: site }, { kind: "customer_to_depot", from: site, to: place("depot_location_id") }];
  else if (direction === "export") plan = [{ kind: "depot_to_customer", from: place("depot_location_id"), to: site }, { kind: "customer_to_port", from: site, to: place("port_location_id") }];
  else plan = [{ kind: "one_way", from: place("from_location_id"), to: place("to_location_id") }];
  if (plan.some((l) => !l.from || !l.to)) return { error: "places" };

  const goods = (load: "full" | "empty" | null) =>
    [containerNo ?? "Container", `${size}'`, type !== "dry" ? type.replace("_", " ") : null, load === "full" ? "full" : load === "empty" ? "empty" : null].filter(Boolean).join(" · ");

  let moveId = id;
  if (moveId) {
    const { data: existing } = await sb.from("hl_container_moves").select("id,direction").eq("id", moveId).eq("org_id", ctx.org.id).maybeSingle<Pick<ContainerMove, "id" | "direction">>();
    if (!existing) return { error: "notFound" };
    if (existing.direction !== direction) return { error: "directionLocked" };
    const { error } = await sb.from("hl_container_moves").update(move).eq("id", moveId);
    if (error) return actionError(error, "containers");
    // update legs that have not started yet (dates, prices, places, goods text)
    const { data: legs } = await sb.from("hl_jobs").select("id,leg_seq,status").eq("container_move_id", moveId).returns<{ id: string; leg_seq: number; status: string }[]>();
    for (const [i, l] of plan.entries()) {
      const leg = (legs ?? []).find((x) => x.leg_seq === i + 1);
      if (!leg || !["booked", "assigned", "quote"].includes(leg.status)) continue;
      await sb
        .from("hl_jobs")
        .update({
          ...side("pickup", l.from!),
          ...side("delivery", l.to!),
          scheduled_date: str(fd, `leg${i + 1}_date`),
          price_net: num(fd, `leg${i + 1}_price`),
          goods_description: goods(legLoad(l.kind)),
          weight_kg: (legLoad(l.kind)) === "full" ? move.gross_weight_kg : null,
          customer_ref: move.booking_ref ?? move.bl_no,
          customer_id: customer.id,
        })
        .eq("id", leg.id);
    }
    await audit(ctx, "container.updated", "container_move", moveId, { container: containerNo });
  } else {
    const { data: created, error } = await sb
      .from("hl_container_moves")
      .insert({ ...move, org_id: ctx.org.id, created_by: ctx.user.id })
      .select("id,reference")
      .single<{ id: string; reference: string }>();
    if (error || !created) return actionError(error ?? new Error("no row"), "containers");
    moveId = created.id;
    for (const [i, l] of plan.entries()) {
      const load = legLoad(l.kind);
      const { error: legErr } = await sb.from("hl_jobs").insert({
        org_id: ctx.org.id,
        reference: "",
        status: "booked",
        customer_id: customer.id,
        customer_ref: move.booking_ref ?? move.bl_no,
        container_move_id: moveId,
        leg_seq: i + 1,
        leg_kind: l.kind,
        ...side("pickup", l.from!),
        ...side("delivery", l.to!),
        scheduled_date: str(fd, `leg${i + 1}_date`),
        price_net: num(fd, `leg${i + 1}_price`),
        currency: ctx.org.currency,
        goods_description: goods(load),
        weight_kg: load === "full" ? move.gross_weight_kg : null,
        temperature_controlled: type === "reefer",
        notes: [move.release_no && i === 0 ? `Release / PIN: ${move.release_no}` : null, move.notes].filter(Boolean).join("\n") || null,
        created_by: ctx.user.id,
      });
      if (legErr) return actionError(legErr, "containers legs");
    }
    await audit(ctx, "container.created", "container_move", moveId, { reference: created.reference, container: containerNo, direction });
  }
  revalidatePath("/app/containers");
  revalidatePath("/app/jobs");
  revalidatePath("/app/dispatch");
  redirect(`/app/containers/${moveId}`);
}

/** Cancel a move and every leg that has not been delivered yet. */
export async function cancelMove(id: string) {
  const ctx = await requireOffice(EDIT);
  const { error } = await ctx.supabase.from("hl_container_moves").update({ status: "cancelled" }).eq("id", id).eq("org_id", ctx.org.id);
  if (error) throw new Error("cancel failed");
  await ctx.supabase.from("hl_jobs").update({ status: "cancelled" }).eq("container_move_id", id).in("status", ["quote", "booked", "assigned"]);
  await audit(ctx, "container.cancelled", "container_move", id);
  revalidatePath(`/app/containers/${id}`);
  revalidatePath("/app/containers");
}

/* ------------------------------------------------------------------ invoice a move */

/** Draft invoice with one line per leg plus the waiting-time (detention) charge, then open it for review. */
export async function invoiceMove(id: string) {
  const ctx = await requireOffice(["owner", "admin", "accountant", "dispatcher"]);
  const sb = ctx.supabase;
  const { data: move } = await sb.from("hl_container_moves").select("*").eq("id", id).eq("org_id", ctx.org.id).maybeSingle<ContainerMove>();
  if (!move) throw new Error("not found");
  if (move.invoice_id) redirect(`/app/invoices/${move.invoice_id}`);
  const { data: legs } = await sb.from("hl_jobs").select("*").eq("container_move_id", id).order("leg_seq").returns<(Job & { leg_seq: number; leg_kind: LegKind })[]>();
  const { data: customer } = move.customer_id ? await sb.from("hl_customers").select("*").eq("id", move.customer_id).maybeSingle<Customer>() : { data: null };
  if (!customer || !legs?.length) throw new Error("missing customer or legs");

  const { data: events } = await sb.from("hl_job_events").select("job_id,created_at").eq("kind", "arrived_delivery").in("job_id", legs.map((l) => l.id));
  const det = detention(move, legs.map((l) => ({ ...l, arrived_delivery_at: events?.find((e) => e.job_id === l.id)?.created_at ?? null })));

  const container = move.container_no ? `${move.container_no} (${move.container_size}')` : `${move.container_size}' container`;
  const lines = legs.map((l) => ({
    description: `${move.reference} · ${container} · ${l.pickup_name ?? l.pickup_city ?? "—"} → ${l.delivery_name ?? l.delivery_city ?? "—"}`,
    quantity: 1,
    unit_price: Number(l.price_net ?? 0),
    job_id: l.id,
  }));
  if (det && det.charge > 0) {
    lines.push({
      description: `${move.reference} · Waiting time at customer: ${det.hours} h, ${det.billableHours} h chargeable after ${move.detention_free_hours} h free`,
      quantity: det.billableHours,
      unit_price: Number(move.detention_rate),
      job_id: null as unknown as string,
    });
  }
  const route = legs.find((l) => l.pickup_country !== ctx.org.country || l.delivery_country !== ctx.org.country) ?? legs[0];
  const vat = suggestVatTreatment({
    sellerCountry: ctx.org.country,
    sellerVatRate: Number(ctx.org.default_vat_rate),
    buyerCountry: customer.country,
    buyerKind: customer.kind,
    buyerVatNumber: customer.vat_number,
    buyerVatVerified: customer.vat_verified,
    pickupCountry: route.pickup_country,
    deliveryCountry: route.delivery_country,
    locale: ctx.org.locale,
  });
  const rate = vat.treatment === "standard" ? vat.rate : 0;
  const totals = computeTotals(lines, rate, ctx.org.currency);
  const { data: number, error: numErr } = await sb.rpc("hl_next_invoice_number", { p_org: ctx.org.id });
  if (numErr || !number) throw new Error("numbering");
  const today = new Date().toISOString().slice(0, 10);
  const due = new Date(Date.now() + (customer.payment_terms_days ?? ctx.org.payment_terms_days) * 86_400_000).toISOString().slice(0, 10);
  const supply = legs.map((l) => (l.delivered_at ?? l.scheduled_date ?? "").slice(0, 10)).filter(Boolean).sort().pop() ?? null;
  const { data: inv, error } = await sb
    .from("hl_invoices")
    .insert({
      org_id: ctx.org.id, customer_id: customer.id, number, status: "draft", issue_date: today, supply_date: supply, due_date: due,
      currency: ctx.org.currency, subtotal: totals.subtotal, vat_rate: rate, vat_amount: totals.vat_amount, total: totals.total,
      vat_treatment: vat.treatment, vat_note: vat.legalNote, seller_snapshot: sellerSnapshot(ctx.org), buyer_snapshot: buyerSnapshot(customer),
      notes: [move.booking_ref && `Booking ${move.booking_ref}`, move.bl_no && `B/L ${move.bl_no}`].filter(Boolean).join(" · ") || null,
      created_by: ctx.user.id,
    })
    .select("id")
    .single<{ id: string }>();
  if (error || !inv) throw new Error(error?.message ?? "insert");
  await sb.from("hl_invoice_lines").insert(
    lines.map((l, i) => ({ org_id: ctx.org.id, invoice_id: inv.id, job_id: l.job_id || null, description: l.description, quantity: l.quantity, unit_price: l.unit_price, amount: totals.amounts[i], position: i })),
  );
  const deliveredLegs = legs.filter((l) => l.status === "delivered").map((l) => l.id);
  if (deliveredLegs.length) await sb.from("hl_jobs").update({ invoice_id: inv.id, status: "invoiced" }).in("id", deliveredLegs).is("invoice_id", null);
  await sb.from("hl_container_moves").update({ invoice_id: inv.id }).eq("id", id);
  await audit(ctx, "container.invoiced", "container_move", id, { invoice: number });
  revalidatePath(`/app/containers/${id}`);
  redirect(`/app/invoices/${inv.id}/edit`);
}

/* ------------------------------------------------------------------ ports, terminals, depots */

export async function saveLocation(_: MoveFormState, fd: FormData): Promise<MoveFormState> {
  const ctx = await requireOffice(EDIT);
  const name = str(fd, "name");
  const kind = str(fd, "kind") ?? "port";
  if (!name) return { error: "nameRequired" };
  if (!LOCATION_KINDS.includes(kind as never)) return { error: "invalid" };
  const ctry = str(fd, "country")?.toUpperCase().slice(0, 2) ?? ctx.org.country;
  if (!country(ctry)) return { error: "invalid" };
  const row = {
    name, kind, country: ctry,
    address: str(fd, "address"), city: str(fd, "city"), postcode: str(fd, "postcode"),
    lat: num(fd, "lat"), lng: num(fd, "lng"),
    opening_hours: str(fd, "opening_hours"), notes: str(fd, "notes"),
  };
  const id = str(fd, "id");
  const q = id
    ? ctx.supabase.from("hl_locations").update(row).eq("id", id).eq("org_id", ctx.org.id)
    : ctx.supabase.from("hl_locations").insert({ ...row, org_id: ctx.org.id });
  const { error } = await q;
  if (error) return actionError(error, "locations");
  revalidatePath("/app/containers/locations");
  return undefined;
}

export async function deleteLocation(id: string) {
  const ctx = await requireOffice(EDIT);
  await ctx.supabase.from("hl_locations").delete().eq("id", id).eq("org_id", ctx.org.id);
  revalidatePath("/app/containers/locations");
}

/** Add the main container ports for the company's region (skips names already saved). */
export async function addPresetPorts() {
  const ctx = await requireOffice(EDIT);
  const { data: existing } = await ctx.supabase.from("hl_locations").select("name").eq("org_id", ctx.org.id);
  const have = new Set((existing ?? []).map((r) => r.name.toLowerCase()));
  const rows = presetsFor(country(ctx.org.country)?.region)
    .filter((p) => !have.has(p.name.toLowerCase()))
    .map((p) => ({ ...p, org_id: ctx.org.id }));
  if (rows.length) await ctx.supabase.from("hl_locations").insert(rows);
  await audit(ctx, "locations.presets_added", "organization", ctx.org.id, { count: rows.length });
  revalidatePath("/app/containers/locations");
  return rows.length;
}
