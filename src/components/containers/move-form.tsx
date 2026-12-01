"use client";
import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowDown, CheckCircle2, Ship, TriangleAlert } from "lucide-react";
import { saveMove } from "@/app/app/containers/actions";
import { Card, CardBody, CardHeader, Field, Input, Select, Textarea, buttonClass } from "@/components/ui";
import { SubmitButton } from "@/components/app/client";
import { SIZES, TYPES, formatContainerNo, validateContainerNo, type ContainerMove, type Direction, type Location } from "@/lib/containers";
import { cn } from "@/lib/utils";

export interface MoveFormInitial {
  move: ContainerMove;
  legs: { leg_seq: number; scheduled_date: string | null; price_net: number | null; started: boolean }[];
  places: Record<string, string>;
}

export function MoveForm({
  customers,
  locations,
  currency,
  initial,
}: {
  customers: { id: string; name: string }[];
  locations: Location[];
  currency: string;
  initial?: MoveFormInitial;
}) {
  const t = useTranslations("containers");
  const [state, action] = React.useActionState(saveMove, undefined);
  const m = initial?.move;
  const [direction, setDirection] = React.useState<Direction>(m?.direction ?? "import");
  const [containerNo, setContainerNo] = React.useState(m?.container_no ?? "");
  const check = containerNo.trim() ? validateContainerNo(containerNo) : null;
  const leg = (n: number) => initial?.legs.find((l) => l.leg_seq === n);
  // the cut-off is typed in the dispatcher's local time; the server converts it with this offset
  const tzOffset = React.useSyncExternalStore(noopSubscribe, () => String(new Date().getTimezoneOffset()), () => "");

  const sel = { locations, places: initial?.places ?? {}, customerLabel: t("form.customerAddress"), chooseLabel: t("form.choose") };
  const portKinds = ["port", "terminal"];
  const depotKinds = ["depot", "terminal", "port", "warehouse"];
  const siteKinds = ["customer_site", "warehouse", "other"];

  const steps =
    direction === "import"
      ? [
          <PlaceSelect {...sel} key="p" name="port_location_id" kinds={portKinds} label={t("form.collectFullAt")} />,
          <PlaceSelect {...sel} key="s" name="site_location_id" kinds={siteKinds} label={t("form.deliverTo")} allowCustomer />,
          <PlaceSelect {...sel} key="d" name="depot_location_id" kinds={depotKinds} label={t("form.returnEmptyTo")} />,
        ]
      : direction === "export"
        ? [
            <PlaceSelect {...sel} key="d" name="depot_location_id" kinds={depotKinds} label={t("form.collectEmptyAt")} />,
            <PlaceSelect {...sel} key="s" name="site_location_id" kinds={siteKinds} label={t("form.loadAt")} allowCustomer />,
            <PlaceSelect {...sel} key="p" name="port_location_id" kinds={portKinds} label={t("form.deliverFullTo")} />,
          ]
        : [
            <PlaceSelect {...sel} key="f" name="from_location_id" kinds={["port", "terminal", "depot", "warehouse", "customer_site", "other"]} label={t("form.from")} allowCustomer />,
            <PlaceSelect {...sel} key="t" name="to_location_id" kinds={["port", "terminal", "depot", "warehouse", "customer_site", "other"]} label={t("form.to")} allowCustomer />,
          ];
  const legCount = direction === "one_way" ? 1 : 2;

  return (
    <form action={action} className="grid gap-6 xl:grid-cols-[1fr_340px]">
      {m && <input type="hidden" name="id" value={m.id} />}
      <div className="space-y-6">
        <Card>
          <CardHeader title={t("form.containerTitle")} />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label={t("form.direction")} className="sm:col-span-2">
              <div className="grid grid-cols-3 gap-2">
                {(["import", "export", "one_way"] as Direction[]).map((d) => (
                  <label
                    key={d}
                    className={cn(
                      "flex cursor-pointer flex-col rounded-xl px-3 py-2.5 text-sm ring-1 transition",
                      direction === d ? "bg-brand-50 font-semibold text-brand-700 ring-2 ring-brand-500" : "ring-slate-200 hover:bg-slate-50",
                      m && m.direction !== d && "pointer-events-none opacity-40",
                    )}
                  >
                    <input type="radio" name="direction" value={d} checked={direction === d} onChange={() => setDirection(d)} className="sr-only" />
                    {t(`direction.${d}`)}
                    <span className="text-xs font-normal text-slate-500">{t(`directionHint.${d}`)}</span>
                  </label>
                ))}
              </div>
            </Field>
            <Field label={t("form.customer")} className="sm:col-span-2">
              <Select name="customer_id" defaultValue={m?.customer_id ?? ""} required>
                <option value="">{t("form.choose")}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={t("form.containerNo")}
              hint={
                check === "ok" ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {t("form.checkOk", { no: formatContainerNo(containerNo) })}
                  </span>
                ) : check === "check_digit" ? (
                  <span className="inline-flex items-center gap-1 text-amber-700">
                    <TriangleAlert className="h-3.5 w-3.5" /> {t("form.checkDigit")}
                  </span>
                ) : check === "format" ? (
                  <span className="text-rose-600">{t("form.checkFormat")}</span>
                ) : (
                  t("form.containerNoHint")
                )
              }
            >
              <Input name="container_no" value={containerNo} onChange={(e) => setContainerNo(e.target.value.toUpperCase())} placeholder="MSCU1234567" className="font-mono uppercase" maxLength={14} />
            </Field>
            {check === "check_digit" && (
              <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-600">
                <input type="checkbox" name="ignore_check_digit" value="1" className="h-4 w-4" /> {t("form.ignoreCheck")}
              </label>
            )}
            <Field label={t("form.sizeType")}>
              <div className="grid grid-cols-2 gap-2">
                <Select name="container_size" defaultValue={m?.container_size ?? "40"}>
                  {SIZES.map((s) => (
                    <option key={s} value={s}>
                      {t(`size.${s}`)}
                    </option>
                  ))}
                </Select>
                <Select name="container_type" defaultValue={m?.container_type ?? "dry"}>
                  {TYPES.map((s) => (
                    <option key={s} value={s}>
                      {t(`type.${s}`)}
                    </option>
                  ))}
                </Select>
              </div>
            </Field>
            <Field label={t("form.seal")} hint={t("form.sealHint")}>
              <Input name="seal_no" defaultValue={m?.seal_no ?? ""} className="font-mono uppercase" maxLength={40} />
            </Field>
            <Field label={t("form.grossWeight")}>
              <Input name="gross_weight_kg" type="number" min={0} step="1" defaultValue={m?.gross_weight_kg ?? ""} />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("form.shippingTitle")} description={t("form.shippingHint")} />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label={t("form.shippingLine")}>
              <Input name="shipping_line" defaultValue={m?.shipping_line ?? ""} placeholder="MSC, Maersk, CMA CGM…" />
            </Field>
            <Field label={t("form.booking")}>
              <Input name="booking_ref" defaultValue={m?.booking_ref ?? ""} />
            </Field>
            <Field label={t("form.bl")}>
              <Input name="bl_no" defaultValue={m?.bl_no ?? ""} />
            </Field>
            <Field label={t("form.release")} hint={t("form.releaseHint")}>
              <Input name="release_no" defaultValue={m?.release_no ?? ""} />
            </Field>
            <Field label={t("form.vessel")}>
              <Input name="vessel" defaultValue={m?.vessel ?? ""} />
            </Field>
            <Field label={t("form.voyage")}>
              <Input name="voyage" defaultValue={m?.voyage ?? ""} />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("form.routeTitle")} description={t("form.routeHint")} />
          <CardBody className="space-y-2">
            {locations.length === 0 && (
              <div className="mb-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
                {t("form.noLocations")}{" "}
                <Link href="/app/containers/locations" className="font-semibold underline">
                  {t("form.addLocations")}
                </Link>
              </div>
            )}
            {steps.map((s, i) => (
              <React.Fragment key={i}>
                {s}
                {i < steps.length - 1 && (
                  <div className="flex items-center gap-3 py-1 pl-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    <ArrowDown className="h-4 w-4 text-brand-500" /> {t("form.legN", { n: i + 1 })}
                  </div>
                )}
              </React.Fragment>
            ))}
            <div className="grid gap-4 pt-3 sm:grid-cols-2">
              {Array.from({ length: legCount }, (_, i) => i + 1).map((n) => (
                <div key={n} className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                  <div className="col-span-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("form.legN", { n })}</div>
                  <Field label={t("form.date")}>
                    <Input name={`leg${n}_date`} type="date" defaultValue={leg(n)?.scheduled_date ?? ""} disabled={leg(n)?.started} />
                  </Field>
                  <Field label={t("form.price", { currency })}>
                    <Input name={`leg${n}_price`} type="number" min={0} step="0.01" defaultValue={leg(n)?.price_net ?? ""} disabled={leg(n)?.started} />
                  </Field>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Ship className="h-4 w-4 text-brand-500" /> {t("form.timeTitle")}
              </span>
            }
          />
          <CardBody className="space-y-4">
            {direction === "import" && (
              <Field label={t("form.portFreeUntil")} hint={t("form.portFreeHint")}>
                <Input name="port_free_until" type="date" defaultValue={m?.port_free_until ?? ""} />
              </Field>
            )}
            {direction === "export" && (
              <Field label={t("form.cutoff")} hint={t("form.cutoffHint")}>
                <Input name="cutoff_at" type="datetime-local" defaultValue={m?.cutoff_at ? toLocalInput(m.cutoff_at) : ""} />
                <input type="hidden" name="tz_offset" value={tzOffset} />
              </Field>
            )}
            {direction !== "one_way" && (
              <>
                <Field label={t("form.atCustomer")}>
                  <Select name="live_unload" defaultValue={m?.live_unload === false ? "0" : "1"}>
                    <option value="1">{t("form.live")}</option>
                    <option value="0">{t("form.drop")}</option>
                  </Select>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label={t("form.freeHours")}>
                    <Input name="detention_free_hours" type="number" min={0} step="0.5" defaultValue={m?.detention_free_hours ?? 2} />
                  </Field>
                  <Field label={t("form.ratePerHour", { currency })}>
                    <Input name="detention_rate" type="number" min={0} step="0.01" defaultValue={m?.detention_rate ?? 0} />
                  </Field>
                </div>
                <p className="text-xs text-slate-500">{t("form.detentionHint")}</p>
              </>
            )}
            <Field label={t("form.notes")}>
              <Textarea name="notes" defaultValue={m?.notes ?? ""} />
            </Field>
          </CardBody>
        </Card>
        {state?.error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200">
            {t.has(`errors.${state.error}`) ? t(`errors.${state.error}`) : t("errors.generic")}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <SubmitButton size="lg" className="w-full">
            {m ? t("form.save") : t("form.create")}
          </SubmitButton>
          <Link href={m ? `/app/containers/${m.id}` : "/app/containers"} className={buttonClass("ghost", "md", "w-full")}>
            {t("form.cancel")}
          </Link>
        </div>
      </div>
    </form>
  );
}

/** Place picker (saved ports / depots / sites, optionally the customer's own address). */
function PlaceSelect({
  name,
  kinds,
  label,
  allowCustomer,
  locations,
  places,
  customerLabel,
  chooseLabel,
}: {
  name: string;
  kinds: string[];
  label: string;
  allowCustomer?: boolean;
  locations: Location[];
  places: Record<string, string>;
  customerLabel: string;
  chooseLabel: string;
}) {
  return (
    <Field label={label}>
      <Select name={name} defaultValue={places[name] ?? (allowCustomer ? "customer" : "")} required>
        {allowCustomer ? <option value="customer">{customerLabel}</option> : <option value="">{chooseLabel}</option>}
        {locations
          .filter((l) => kinds.includes(l.kind))
          .map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
              {l.city ? ` · ${l.city}` : ""}
            </option>
          ))}
      </Select>
    </Field>
  );
}

/** ISO timestamp → "YYYY-MM-DDTHH:mm" in the browser's local time (for datetime-local inputs). */
function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const noopSubscribe = () => () => {};
