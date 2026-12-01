// Container shuttling: ISO 6346 container numbers, move templates (legs), live state, alerts and
// waiting-time (detention) charges. Pure functions — used by pages, server actions and tests.

export type Direction = "import" | "export" | "one_way";
export type ContainerSize = "20" | "40" | "40HC" | "45HC";
export type ContainerType = "dry" | "reefer" | "open_top" | "flat_rack" | "tank" | "other";
export type LegKind = "port_to_customer" | "customer_to_depot" | "depot_to_customer" | "customer_to_port" | "one_way";
export type LocationKind = "port" | "terminal" | "depot" | "warehouse" | "customer_site" | "other";

export const SIZES: ContainerSize[] = ["20", "40", "40HC", "45HC"];
export const TYPES: ContainerType[] = ["dry", "reefer", "open_top", "flat_rack", "tank", "other"];
export const LOCATION_KINDS: LocationKind[] = ["port", "terminal", "depot", "warehouse", "customer_site", "other"];

export interface ContainerMove {
  id: string;
  org_id: string;
  reference: string;
  customer_id: string | null;
  direction: Direction;
  container_no: string | null;
  container_size: ContainerSize;
  container_type: ContainerType;
  seal_no: string | null;
  gross_weight_kg: number | null;
  shipping_line: string | null;
  booking_ref: string | null;
  bl_no: string | null;
  vessel: string | null;
  voyage: string | null;
  release_no: string | null;
  cutoff_at: string | null;
  port_free_until: string | null;
  detention_free_hours: number;
  detention_rate: number;
  live_unload: boolean;
  status: "planned" | "active" | "completed" | "cancelled";
  notes: string | null;
  invoice_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Location {
  id: string;
  org_id: string;
  name: string;
  kind: LocationKind;
  address: string | null;
  city: string | null;
  postcode: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
  opening_hours: string | null;
  notes: string | null;
}

/** Minimal leg (job) data needed for state / alerts. */
export interface LegInfo {
  id: string;
  leg_seq: number | null;
  leg_kind: LegKind | null;
  status: string;
  picked_up_at: string | null;
  delivered_at: string | null;
  /** time the driver tapped "arrived at delivery" (live unload / load) */
  arrived_delivery_at?: string | null;
  price_net?: number | null;
}

/* ------------------------------------------------------------------ ISO 6346 */

const LETTER: Record<string, number> = {};
{
  let v = 10;
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    if (v % 11 === 0) v++; // 11, 22, 33 are skipped
    LETTER[ch] = v++;
  }
}

/** Normalise "mscu 123456-7" → "MSCU1234567". */
export function normaliseContainerNo(v: string | null | undefined) {
  return (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Check digit of the first 10 characters (owner code + category + serial). */
export function containerCheckDigit(first10: string): number | null {
  if (!/^[A-Z]{4}\d{6}$/.test(first10)) return null;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = first10[i];
    const val = i < 4 ? LETTER[c] : Number(c);
    sum += val * 2 ** i;
  }
  return (sum % 11) % 10;
}

export type ContainerNoCheck = "ok" | "format" | "check_digit";

export function validateContainerNo(raw: string): ContainerNoCheck {
  const v = normaliseContainerNo(raw);
  if (!/^[A-Z]{3}[UJZR][0-9]{7}$/.test(v)) return "format";
  return containerCheckDigit(v.slice(0, 10)) === Number(v[10]) ? "ok" : "check_digit";
}

/** "MSCU 123456 7" for display. */
export function formatContainerNo(v: string | null | undefined) {
  const n = normaliseContainerNo(v);
  return n.length === 11 ? `${n.slice(0, 4)} ${n.slice(4, 10)} ${n[10]}` : n;
}

/* ------------------------------------------------------------------ legs */

export function legKinds(direction: Direction): LegKind[] {
  if (direction === "import") return ["port_to_customer", "customer_to_depot"];
  if (direction === "export") return ["depot_to_customer", "customer_to_port"];
  return ["one_way"];
}

/** Which leg ends at the customer, and which one leaves the customer (for waiting time). */
function customerLegs(direction: Direction, legs: LegInfo[]) {
  const sorted = [...legs].sort((a, b) => (a.leg_seq ?? 0) - (b.leg_seq ?? 0));
  if (direction === "one_way") return { arrive: undefined, leave: undefined, sorted };
  return { arrive: sorted[0], leave: sorted[1], sorted };
}

/* ------------------------------------------------------------------ state */

export type ContainerState =
  | "planned"
  | "at_port"
  | "empty_at_depot"
  | "to_customer"
  | "at_customer"
  | "returning_empty"
  | "to_port"
  | "returned"
  | "delivered_to_port"
  | "in_transit"
  | "delivered"
  | "cancelled";

const done = (l?: LegInfo) => !!l && (l.status === "delivered" || l.status === "invoiced");
const moving = (l?: LegInfo) => !!l && l.status === "in_transit";

export function containerState(move: Pick<ContainerMove, "direction" | "status">, legs: LegInfo[]): ContainerState {
  if (move.status === "cancelled") return "cancelled";
  const { sorted } = customerLegs(move.direction, legs);
  const [a, b] = sorted;
  if (move.direction === "one_way") return done(a) ? "delivered" : moving(a) ? "in_transit" : "planned";
  if (move.direction === "import") {
    if (done(b)) return "returned";
    if (moving(b)) return "returning_empty";
    if (done(a)) return "at_customer";
    if (moving(a)) return "to_customer";
    return "at_port";
  }
  if (done(b)) return "delivered_to_port";
  if (moving(b)) return "to_port";
  if (done(a)) return "at_customer";
  if (moving(a)) return "to_customer";
  return "empty_at_depot";
}

export const STATE_TONE: Record<ContainerState, "slate" | "brand" | "amber" | "green" | "sky" | "violet" | "red"> = {
  planned: "slate",
  at_port: "violet",
  empty_at_depot: "slate",
  to_customer: "sky",
  at_customer: "amber",
  returning_empty: "sky",
  to_port: "sky",
  returned: "green",
  delivered_to_port: "green",
  in_transit: "sky",
  delivered: "green",
  cancelled: "red",
};

/* ------------------------------------------------------------------ waiting time / detention */

export interface Detention {
  /** hours at the customer so far (or in total once the container left) */
  hours: number;
  billableHours: number;
  charge: number;
  running: boolean;
  start: string | null;
  end: string | null;
}

export function detention(move: Pick<ContainerMove, "direction" | "detention_free_hours" | "detention_rate">, legs: LegInfo[], now = Date.now()): Detention | null {
  const { arrive, leave } = customerLegs(move.direction, legs);
  if (!arrive) return null;
  const start = arrive.arrived_delivery_at ?? arrive.delivered_at;
  if (!start) return null;
  const end = leave?.picked_up_at ?? null;
  const hours = Math.max(0, ((end ? new Date(end).getTime() : now) - new Date(start).getTime()) / 3_600_000);
  // each started hour after the free time, with a 5-minute grace so a few minutes over don't add an hour
  const billableHours = Math.max(0, Math.ceil(hours - Number(move.detention_free_hours || 0) - 5 / 60));
  return {
    hours: Math.round(hours * 10) / 10,
    billableHours,
    charge: Math.round(billableHours * Number(move.detention_rate || 0) * 100) / 100,
    running: !end,
    start,
    end,
  };
}

/* ------------------------------------------------------------------ alerts */

export type AlertKind = "port_free_time" | "port_free_time_over" | "cutoff" | "cutoff_missed" | "detention";
export interface MoveAlert {
  kind: AlertKind;
  severity: "warn" | "danger";
  at?: string;
  hours?: number;
}

export function moveAlerts(move: ContainerMove, legs: LegInfo[], now = Date.now()): MoveAlert[] {
  if (move.status === "cancelled" || move.status === "completed") return [];
  const out: MoveAlert[] = [];
  const { sorted } = customerLegs(move.direction, legs);
  const [a, b] = sorted;
  // import: container still at the port near / past its last free day (demurrage)
  if (move.direction === "import" && move.port_free_until && !a?.picked_up_at) {
    const endOfFreeDay = new Date(move.port_free_until + "T23:59:59").getTime();
    if (endOfFreeDay < now) out.push({ kind: "port_free_time_over", severity: "danger", at: move.port_free_until });
    else if (endOfFreeDay - now < 36 * 3_600_000) out.push({ kind: "port_free_time", severity: "warn", at: move.port_free_until });
  }
  // export: full container not yet at the port near / after the cut-off
  const last = move.direction === "export" ? b : undefined;
  if (move.direction === "export" && move.cutoff_at && !done(last)) {
    const cut = new Date(move.cutoff_at).getTime();
    if (cut < now) out.push({ kind: "cutoff_missed", severity: "danger", at: move.cutoff_at });
    else if (cut - now < 24 * 3_600_000) out.push({ kind: "cutoff", severity: "warn", at: move.cutoff_at });
  }
  const d = detention(move, legs, now);
  if (d && d.running && d.billableHours > 0) out.push({ kind: "detention", severity: "warn", hours: d.hours });
  return out;
}

/* ------------------------------------------------------------------ preset ports */

export interface PresetLocation {
  name: string;
  kind: LocationKind;
  city: string;
  country: string;
  lat: number;
  lng: number;
}

export const PRESET_PORTS: PresetLocation[] = [
  // GCC
  { name: "Jeddah Islamic Port", kind: "port", city: "Jeddah", country: "SA", lat: 21.4637, lng: 39.16 },
  { name: "King Abdulaziz Port (Dammam)", kind: "port", city: "Dammam", country: "SA", lat: 26.497, lng: 50.204 },
  { name: "King Abdullah Port", kind: "port", city: "King Abdullah Economic City", country: "SA", lat: 22.505, lng: 39.096 },
  { name: "Jubail Commercial Port", kind: "port", city: "Jubail", country: "SA", lat: 27.033, lng: 49.662 },
  { name: "Jebel Ali Port", kind: "port", city: "Dubai", country: "AE", lat: 25.011, lng: 55.061 },
  { name: "Khalifa Port", kind: "port", city: "Abu Dhabi", country: "AE", lat: 24.807, lng: 54.645 },
  { name: "Hamad Port", kind: "port", city: "Doha", country: "QA", lat: 25.004, lng: 51.601 },
  { name: "Khalifa Bin Salman Port", kind: "port", city: "Hidd", country: "BH", lat: 26.155, lng: 50.715 },
  { name: "Port of Sohar", kind: "port", city: "Sohar", country: "OM", lat: 24.498, lng: 56.615 },
  { name: "Port of Salalah", kind: "port", city: "Salalah", country: "OM", lat: 16.945, lng: 54.005 },
  { name: "Shuwaikh Port", kind: "port", city: "Kuwait City", country: "KW", lat: 29.355, lng: 47.93 },
  // UK
  { name: "Port of Felixstowe", kind: "port", city: "Felixstowe", country: "GB", lat: 51.955, lng: 1.305 },
  { name: "London Gateway", kind: "port", city: "Stanford-le-Hope", country: "GB", lat: 51.505, lng: 0.48 },
  { name: "Port of Southampton", kind: "port", city: "Southampton", country: "GB", lat: 50.903, lng: -1.43 },
  { name: "Port of Liverpool", kind: "port", city: "Liverpool", country: "GB", lat: 53.459, lng: -3.02 },
  // EU
  { name: "Port of Rotterdam (Maasvlakte)", kind: "port", city: "Rotterdam", country: "NL", lat: 51.953, lng: 4.048 },
  { name: "Port of Antwerp-Bruges", kind: "port", city: "Antwerp", country: "BE", lat: 51.277, lng: 4.346 },
  { name: "Port of Hamburg", kind: "port", city: "Hamburg", country: "DE", lat: 53.532, lng: 9.935 },
  { name: "Bremerhaven", kind: "port", city: "Bremerhaven", country: "DE", lat: 53.571, lng: 8.534 },
  { name: "Le Havre", kind: "port", city: "Le Havre", country: "FR", lat: 49.48, lng: 0.13 },
  { name: "Port of Valencia", kind: "port", city: "Valencia", country: "ES", lat: 39.445, lng: -0.319 },
  { name: "Port of Algeciras", kind: "port", city: "Algeciras", country: "ES", lat: 36.136, lng: -5.44 },
  { name: "DCT Gdańsk", kind: "port", city: "Gdańsk", country: "PL", lat: 54.392, lng: 18.702 },
];

/** Presets that fit a company's region. */
export function presetsFor(region: "uk" | "eu" | "europe" | "gcc" | undefined) {
  const gcc = ["SA", "AE", "QA", "BH", "OM", "KW"];
  if (region === "gcc") return PRESET_PORTS.filter((p) => gcc.includes(p.country));
  return PRESET_PORTS.filter((p) => !gcc.includes(p.country));
}

/** Full or empty on a leg (import: full to the customer, empty back; export: empty to the customer, full to the port). */
export function legLoad(kind: LegKind | null | undefined): "full" | "empty" | null {
  if (kind === "port_to_customer" || kind === "customer_to_port") return "full";
  if (kind === "customer_to_depot" || kind === "depot_to_customer") return "empty";
  return null;
}
