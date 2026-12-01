"use client";
import * as React from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, FileText, Loader2, RotateCcw, Sparkles, Upload, X } from "lucide-react";
import { Button, Card, CardBody, Textarea } from "@/components/ui";
import { readOrder, type IntakePrefill, type IntakeState, type IntakeStop } from "@/app/app/jobs/intake-actions";
import { JobForm, type JobFormCustomer, type JobFormDriver, type JobFormVehicle } from "./job-form";
import type { Job, PricingSettings } from "@/lib/types";

const ACCEPT = "application/pdf,image/png,image/jpeg,image/webp,image/gif";
const MAX_BYTES = 3.5 * 1024 * 1024;
const MAX_SIDE = 2000;

/** Phone photos are often 5–10 MB: scale to ≤2000 px JPEG before upload (the model downsamples anyway). */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/** "2026-12-03T08:00" in the dispatcher's time zone → ISO string the form stores. */
function localToIso(v: string | null) {
  if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
  const d = new Date(v.slice(0, 16));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function stop(prefix: "pickup" | "delivery", s: IntakeStop): Partial<Job> {
  const country = s.country && /^[A-Za-z]{2}$/.test(s.country) ? s.country.toUpperCase() : undefined;
  const o: Record<string, unknown> = {
    [`${prefix}_name`]: s.company,
    [`${prefix}_address`]: s.address,
    [`${prefix}_city`]: s.city,
    [`${prefix}_postcode`]: s.postcode,
    [`${prefix}_contact`]: s.contact,
    [`${prefix}_phone`]: s.phone,
    [`${prefix}_lat`]: s.lat,
    [`${prefix}_lng`]: s.lng,
    [`${prefix}_from`]: localToIso(s.window_from),
    [`${prefix}_to`]: localToIso(s.window_to),
  };
  if (country) o[`${prefix}_country`] = country;
  return o as Partial<Job>;
}

function toDraft(p: IntakePrefill, currency: string): Partial<Job> {
  const priceOk = p.price_net != null && (!p.price_currency || p.price_currency.toUpperCase() === currency.toUpperCase());
  return {
    ...stop("pickup", p.pickup),
    ...stop("delivery", p.delivery),
    customer_id: p.customer_id,
    customer_ref: p.customer_ref,
    goods_description: p.goods_description,
    weight_kg: p.weight_kg,
    pallets: p.pallets != null ? Math.round(p.pallets) : null,
    volume_m3: p.volume_m3,
    adr: p.adr,
    adr_un_number: p.adr_un_number,
    temperature_controlled: p.temperature_controlled,
    scheduled_date: p.scheduled_date && /^\d{4}-\d{2}-\d{2}$/.test(p.scheduled_date) ? p.scheduled_date : null,
    price_net: priceOk ? p.price_net : null,
    notes: p.notes,
  } as Partial<Job>;
}

type FormProps = {
  org: { currency: string; distance_unit: "km" | "mi"; pricing: PricingSettings; country: string };
  customers: JobFormCustomer[];
  drivers: JobFormDriver[];
  vehicles: JobFormVehicle[];
  defaultCustomerId?: string;
  defaultQuote?: boolean;
};

/** New-job page with the "read an order" panel on top; a successful read re-mounts the form pre-filled. */
export function NewJobWithIntake(props: FormProps) {
  const t = useTranslations("jobs.intake");
  const [pending, startTransition] = React.useTransition();
  const [state, setState] = React.useState<IntakeState>(undefined);
  const [file, setFile] = React.useState<File | null>(null);
  const [text, setText] = React.useState("");
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [applied, setApplied] = React.useState<{ n: number; prefill: IntakePrefill } | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const pick = async (f: File | undefined | null) => {
    setLocalError(null);
    if (!f) return;
    if (!ACCEPT.split(",").includes(f.type)) return setLocalError("bad_type");
    const small = await shrinkImage(f);
    if (small.size > MAX_BYTES) return setLocalError("too_large");
    setFile(small);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!file && !text.trim()) return setLocalError("empty");
    const fd = new FormData();
    if (file) fd.set("file", file);
    fd.set("text", text);
    startTransition(async () => {
      const res = await readOrder(undefined, fd);
      setState(res);
      if (res?.prefill) setApplied((a) => ({ n: (a?.n ?? 0) + 1, prefill: res.prefill! }));
    });
  };

  const error = localError ?? (pending ? null : state?.error);
  const prefill = applied?.prefill;
  const draft = prefill ? toDraft(prefill, props.org.currency) : undefined;
  const unmatchedCustomer = prefill && !prefill.customer_id && prefill.customer_name;
  const priceSkipped = prefill && prefill.price_net != null && draft?.price_net == null;
  const noGeo = prefill && (prefill.pickup.lat == null || prefill.delivery.lat == null);

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <CardBody className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="font-semibold text-slate-900">{t("title")}</div>
              <p className="text-sm text-slate-500">{t("subtitle")}</p>
            </div>
          </div>

          <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pick(e.dataTransfer.files?.[0]);
              }}
              className={`flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center text-sm transition ${
                dragging ? "border-brand-400 bg-brand-50/60" : "border-slate-200"
              }`}
            >
              {file ? (
                <div className="flex max-w-full items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-slate-700">
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="truncate">{file.name}</span>
                  <button type="button" onClick={() => setFile(null)} className="text-slate-400 hover:text-slate-700" aria-label={t("remove")}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  <Upload className="h-5 w-5 text-slate-400" />
                  <span className="text-slate-500">{t("drop")}</span>
                  <Button type="button" variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
                    {t("choose")}
                  </Button>
                </>
              )}
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPT}
                className="hidden"
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("pastePlaceholder")}
              className="min-h-28"
              maxLength={30000}
            />
            <div className="flex flex-wrap items-center gap-3 md:col-span-2">
              <Button type="submit" disabled={pending}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {pending ? t("reading") : t("read")}
              </Button>
              {applied && !pending && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setApplied(null);
                    setFile(null);
                    setText("");
                  }}
                >
                  <RotateCcw className="h-4 w-4" /> {t("clear")}
                </Button>
              )}
              <p className="text-xs text-slate-400">{t("privacy")}</p>
            </div>
          </form>

          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10">
              {t.has(`errors.${error}`) ? t(`errors.${error}`, { minutes: Math.ceil((state?.retryAfter ?? 60) / 60) }) : t("errors.failed")}
            </p>
          )}

          {prefill && !pending && !error && (
            <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4" /> {t("check")}
              </div>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                {unmatchedCustomer && <li>{t("customerNotFound", { name: prefill.customer_name! })}</li>}
                {priceSkipped && <li>{t("priceCurrency", { price: `${prefill.price_net} ${prefill.price_currency}` })}</li>}
                {noGeo && <li>{t("noGeo")}</li>}
                {prefill.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </CardBody>
      </Card>

      <JobForm key={applied?.n ?? 0} {...props} draft={draft} />
    </div>
  );
}
