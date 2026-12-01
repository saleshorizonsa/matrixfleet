"use server";
import { getLocale } from "next-intl/server";
import { requireOffice } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { geocode } from "@/lib/geo";
import { orgTimeZone } from "@/lib/documents-containers";
import { extractJobDraft, MAX_FILE_BYTES, type JobDraft } from "@/lib/ai/intake";

export type IntakeStop = JobDraft["pickup"] & { lat: number | null; lng: number | null };
export type IntakePrefill = Omit<JobDraft, "pickup" | "delivery" | "is_transport_order"> & {
  pickup: IntakeStop;
  delivery: IntakeStop;
  customer_id: string | null;
};
export type IntakeState = { prefill?: IntakePrefill; error?: string; retryAfter?: number } | undefined;

const LANG: Record<string, string> = { en: "English", de: "German", es: "Spanish", fr: "French", pl: "Polish" };

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(ltd|limited|gmbh|ag|sa|sl|sas|sarl|bv|nv|llc|inc|plc|sp\.? z o\.?o\.?|co|kg|est|company)\b\.?/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

async function locate(s: JobDraft["pickup"]): Promise<{ lat: number | null; lng: number | null }> {
  const country = s.country && /^[A-Za-z]{2}$/.test(s.country) ? s.country.toLowerCase() : undefined;
  const tries = [
    [s.address, s.postcode, s.city].filter(Boolean).join(", "),
    [s.postcode, s.city].filter(Boolean).join(" "),
  ].filter((q, i, a) => q && a.indexOf(q) === i);
  for (const q of tries) {
    try {
      const [hit] = await geocode(q, country);
      if (hit) return { lat: hit.lat, lng: hit.lng };
    } catch {
      /* geocoding is best effort */
    }
  }
  return { lat: null, lng: null };
}

/** Read an order (file and/or pasted text) and return a pre-fill for the new-job form. Saves nothing. */
export async function readOrder(_: IntakeState, fd: FormData): Promise<IntakeState> {
  const ctx = await requireOffice(["owner", "admin", "dispatcher"]);

  const limit = await rateLimit([
    { scope: "ai-intake-user", value: ctx.user.id, max: 10, windowSec: 600 },
    { scope: "ai-intake-org-h", value: ctx.org.id, max: 40, windowSec: 3600 },
    { scope: "ai-intake-org-d", value: ctx.org.id, max: 200, windowSec: 86400 },
  ]);
  if (!limit.ok) return { error: "limit", retryAfter: limit.retryAfter };

  const text = typeof fd.get("text") === "string" ? String(fd.get("text")) : "";
  const f = fd.get("file");
  let file: { bytes: Uint8Array; type: string; name: string } | undefined;
  if (f instanceof File && f.size > 0) {
    if (f.size > MAX_FILE_BYTES) return { error: "too_large" };
    file = { bytes: new Uint8Array(await f.arrayBuffer()), type: f.type, name: f.name };
  }

  const locale = await getLocale();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: orgTimeZone(ctx.org.country), dateStyle: "short" }).format(new Date());
  const res = await extractJobDraft({ text, file }, { company: ctx.org.legal_name || ctx.org.name, language: LANG[locale] ?? "English", today });
  if (!res.ok) return { error: res.error };
  const { is_transport_order: _ignored, pickup, delivery, ...rest } = res.draft;
  void _ignored;

  // match the ordering company against existing customers
  let customer_id: string | null = null;
  if (rest.customer_name) {
    const { data } = await ctx.supabase.from("hl_customers").select("id, name").eq("org_id", ctx.org.id);
    const want = norm(rest.customer_name);
    const list = (data ?? []) as { id: string; name: string }[];
    const hit =
      list.find((c) => norm(c.name) === want) ??
      (want.length >= 4 ? list.find((c) => norm(c.name).includes(want) || want.includes(norm(c.name))) : undefined);
    customer_id = hit?.id ?? null;
  }

  const [p, d] = await Promise.all([locate(pickup), locate(delivery)]);
  await audit(ctx, "job.ai_intake", "job", undefined, { source: file ? file.type : "text", customer_matched: !!customer_id });
  return { prefill: { ...rest, customer_id, pickup: { ...pickup, ...p }, delivery: { ...delivery, ...d } } };
}
