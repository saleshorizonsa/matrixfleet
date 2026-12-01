import "server-only";
// Container documents: EIR (inspection) and waiting-time claim pack.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildEirPdf } from "@/lib/pdf/eir";
import { buildClaimPdf, type ClaimEvent } from "@/lib/pdf/claim";
import { detention, type ContainerMove, type LegKind } from "@/lib/containers";
import type { Job, Organization } from "@/lib/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = SupabaseClient<any, any, any>;

const TZ: Record<string, string> = {
  SA: "Asia/Riyadh", AE: "Asia/Dubai", QA: "Asia/Qatar", BH: "Asia/Bahrain", OM: "Asia/Muscat", KW: "Asia/Kuwait",
  GB: "Europe/London", IE: "Europe/Dublin", PT: "Europe/Lisbon", FI: "Europe/Helsinki", EE: "Europe/Tallinn", LV: "Europe/Riga",
  LT: "Europe/Vilnius", RO: "Europe/Bucharest", BG: "Europe/Sofia", GR: "Europe/Athens", CY: "Asia/Nicosia",
};
export const orgTimeZone = (country: string) => TZ[country] ?? "Europe/Berlin";

async function download(sb: Sb, path: string | null | undefined) {
  if (!path) return null;
  try {
    const { data } = await sb.storage.from("hl-pod").download(path);
    return data ? new Uint8Array(await data.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ EIR */

export async function renderEir(sb: Sb, org: Organization, id: string) {
  const { data: eir } = await sb.from("hl_container_eirs").select("*").eq("id", id).eq("org_id", org.id).maybeSingle();
  if (!eir) return null;
  const [{ data: move }, { data: job }] = await Promise.all([
    sb.from("hl_container_moves").select("reference, container_no, container_size, container_type, shipping_line, booking_ref, bl_no").eq("id", eir.move_id).maybeSingle(),
    sb.from("hl_jobs").select("reference, pickup_name, pickup_city, delivery_name, delivery_city, driver:hl_drivers(full_name), vehicle:hl_vehicles(registration)").eq("id", eir.job_id).maybeSingle(),
  ]);
  if (!move || !job) return null;
  const photos = (eir.photos as { side: string; path: string; damaged: boolean; note: string | null }[]) ?? [];
  const [bytes, sealPhoto, signature] = await Promise.all([
    Promise.all(photos.map((p) => download(sb, p.path))),
    download(sb, eir.seal_photo_path),
    download(sb, eir.signature_path),
  ]);
  const j = job as unknown as { reference: string; pickup_name: string | null; pickup_city: string | null; delivery_name: string | null; delivery_city: string | null; driver: { full_name: string } | null; vehicle: { registration: string } | null };
  const pdf = await buildEirPdf({
    company: org.legal_name || org.name,
    eir,
    move,
    job: { reference: j.reference, from: j.pickup_name ?? j.pickup_city ?? "—", to: j.delivery_name ?? j.delivery_city ?? "—" },
    driver: j.driver?.full_name ?? null,
    vehicle: j.vehicle?.registration ?? null,
    photos: photos.map((p, n) => ({ side: p.side, damaged: p.damaged, note: p.note, bytes: bytes[n] })),
    sealPhoto,
    signature,
    timeZone: orgTimeZone(org.country),
  });
  const name = `EIR-${move.container_no ?? move.reference}-${eir.stage}.pdf`;
  return { bytes: pdf, filename: name, title: `EIR ${move.container_no ?? move.reference}`, number: move.reference, status: "issued" };
}

/* ------------------------------------------------------------------ waiting-time claim */

const LABEL: Record<string, string> = {
  start: "Driver started the job",
  arrived_pickup: "Arrived at pickup",
  collected: "Collected",
  arrived_delivery: "Arrived at delivery",
  pod: "Delivered — proof of delivery signed",
};

export async function renderClaim(sb: Sb, org: Organization, moveId: string) {
  const { data: move } = await sb.from("hl_container_moves").select("*, customer:hl_customers(name)").eq("id", moveId).eq("org_id", org.id).maybeSingle<ContainerMove & { customer: { name: string } | null }>();
  if (!move || move.direction === "one_way") return null;
  const { data: legs } = await sb.from("hl_jobs").select("*").eq("container_move_id", moveId).order("leg_seq").returns<(Job & { leg_seq: number; leg_kind: LegKind | null; driver_id: string | null })[]>();
  if (!legs?.length) return null;
  const { data: events } = await sb
    .from("hl_job_events")
    .select("job_id, kind, status, message, lat, lng, created_at")
    .in("job_id", legs.map((l) => l.id))
    .order("created_at");
  const ev = (events ?? []) as { job_id: string; kind: string; status: string | null; message: string | null; lat: number | null; lng: number | null; created_at: string }[];
  const [a, b] = legs;
  const arrivedEv = ev.filter((e) => e.job_id === a.id && e.kind === "arrived_delivery").at(-1);
  const det = detention(move, legs.map((l) => ({ ...l, arrived_delivery_at: l.id === a.id ? arrivedEv?.created_at ?? null : null })));
  if (!det) return null;

  // nearest GPS fix of the driver around a moment (within 15 minutes)
  const near = async (driverId: string | null, iso: string | null) => {
    if (!driverId || !iso) return { lat: null, lng: null };
    const t = new Date(iso).getTime();
    const { data } = await sb
      .from("hl_driver_locations")
      .select("lat, lng, recorded_at")
      .eq("driver_id", driverId)
      .gte("recorded_at", new Date(t - 15 * 60_000).toISOString())
      .lte("recorded_at", new Date(t + 15 * 60_000).toISOString())
      .limit(50);
    const best = (data ?? []).sort((x, y) => Math.abs(new Date(x.recorded_at).getTime() - t) - Math.abs(new Date(y.recorded_at).getTime() - t))[0];
    return best ? { lat: best.lat as number, lng: best.lng as number } : { lat: null, lng: null };
  };
  const arrivalGps = arrivedEv?.lat != null ? { lat: arrivedEv.lat, lng: arrivedEv.lng } : await near(a.driver_id, det.start);
  const departureGps = det.end ? await near(b?.driver_id ?? a.driver_id, det.end) : { lat: null, lng: null };

  const timeline: ClaimEvent[] = ev
    .filter((e) => !["assigned", "location", "created"].includes(e.kind))
    .map((e) => ({
      at: e.created_at,
      label: LABEL[e.kind] ?? (e.kind === "status" ? `Status: ${String(e.status ?? "").replace("_", " ")}` : e.message ?? e.kind),
      job: legs.find((l) => l.id === e.job_id)?.reference ?? "",
      lat: e.lat,
      lng: e.lng,
    }));

  const evidencePaths = [...(a.pod_photo_paths ?? []).slice(0, 4), a.pod_signature_path].filter(Boolean) as string[];
  const evidence = await Promise.all(evidencePaths.slice(0, 6).map(async (p, n) => ({ label: p.includes("signature") ? "Delivery signature" : `Photo at customer ${n + 1}`, bytes: await download(sb, p) })));

  const pdf = await buildClaimPdf({
    company: org.legal_name || org.name,
    customer: move.customer?.name ?? "—",
    currency: org.currency,
    timeZone: orgTimeZone(org.country),
    move,
    arrival: det.start ? { at: det.start, ...arrivalGps, place: a.delivery_name ?? a.delivery_city ?? "" } : null,
    departure: det.end ? { at: det.end, ...departureGps } : null,
    hours: det.hours,
    freeHours: Number(move.detention_free_hours),
    billableHours: det.billableHours,
    rate: Number(move.detention_rate),
    charge: det.charge,
    events: timeline,
    evidence,
    podSignedBy: a.pod_signed_by,
  });
  return { bytes: pdf, filename: `Waiting-time-claim-${move.reference}.pdf`, title: `Waiting time claim ${move.reference}`, number: move.reference, status: move.status, customerId: move.customer_id };
}
