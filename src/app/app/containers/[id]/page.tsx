import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck, Clock, ExternalLink, ShieldAlert, Ship, Truck, UserRound } from "lucide-react";
import { requireOffice } from "@/lib/auth";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui";
import { StatusBadge } from "@/components/app/status-badge";
import { MoveActions } from "@/components/containers/move-actions";
import { DocumentToolbar } from "@/components/documents/document-toolbar";
import { containerState, detention, formatContainerNo, legLoad, moveAlerts } from "@/lib/containers";
import { effectiveStatus, loadMoves } from "@/lib/containers-data";
import { date, dateTime, intlLocale, money } from "@/lib/format";
import type { JobStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata = { title: "Container move" };

export default async function MovePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireOffice();
  const t = await getTranslations("containers");
  const loc = intlLocale(await getLocale());
  const [row] = await loadMoves(ctx, { id });
  if (!row) notFound();
  const move = { ...row.move, status: effectiveStatus(row.move, row.legs) };
  const legs = row.legs;
  const state = containerState(move, legs);
  const alerts = moveAlerts(move, legs);
  const det = detention(move, legs);
  const canEdit = ["owner", "admin", "dispatcher"].includes(ctx.membership.role);
  const { data: eirs } = await ctx.supabase
    .from("hl_container_eirs")
    .select("id, job_id, stage, condition, signed_by, photos, created_at")
    .eq("move_id", move.id)
    .order("created_at")
    .returns<{ id: string; job_id: string; stage: "pickup" | "delivery"; condition: "ok" | "damaged"; signed_by: string | null; photos: unknown[]; created_at: string }[]>();
  const { data: cust } = move.customer_id
    ? await ctx.supabase.from("hl_customers").select("email, phone").eq("id", move.customer_id).maybeSingle<{ email: string | null; phone: string | null }>()
    : { data: null };
  const company = ctx.org.legal_name || ctx.org.name;
  const label = move.container_no ? formatContainerNo(move.container_no) : move.reference;

  const info: [string, React.ReactNode][] = [
    [t("form.shippingLine"), move.shipping_line],
    [t("form.booking"), move.booking_ref],
    [t("form.bl"), move.bl_no],
    [t("form.release"), move.release_no],
    [t("form.vessel"), [move.vessel, move.voyage].filter(Boolean).join(" / ") || null],
    [t("form.seal"), move.seal_no],
    [t("form.grossWeight"), move.gross_weight_kg ? `${Number(move.gross_weight_kg).toLocaleString(loc)} kg` : null],
    [move.direction === "export" ? t("form.cutoff") : t("form.portFreeUntil"), move.direction === "export" ? (move.cutoff_at ? dateTime(move.cutoff_at, loc) : null) : move.port_free_until ? date(move.port_free_until, loc) : null],
  ];

  return (
    <div>
      <Link href="/app/containers" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> {t("title")}
      </Link>

      <div className="relative mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-ink-900 via-ink-800 to-brand-900 p-6 text-white shadow-xl shadow-brand-900/20 ring-1 ring-white/10 sm:p-7">
        <div className="bg-grid absolute inset-0 opacity-40" />
        <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-brand-500/40 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm text-white/60">
              <span className="font-mono">{move.reference}</span>
              <span>·</span>
              <span>{t(`direction.${move.direction}`)}</span>
              <span>·</span>
              <span>{move.customer?.name ?? "—"}</span>
            </div>
            <h1 className="mt-1 font-mono text-3xl font-extrabold tracking-tight sm:text-4xl">{move.container_no ? formatContainerNo(move.container_no) : t("noNumber")}</h1>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/15">{t(`size.${move.container_size}`)}</span>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/15">{t(`type.${move.container_type}`)}</span>
              <span className="rounded-full bg-lime-signal px-3 py-1 text-xs font-bold text-ink-900">{t(`state.${state}`)}</span>
            </div>
          </div>
          <MoveActions id={move.id} invoiceId={move.invoice_id} cancelled={move.status === "cancelled"} canEdit={canEdit} />
        </div>
      </div>

      {alerts.length > 0 && (
        <div className="mb-6 space-y-2">
          {alerts.map((a) => (
            <div
              key={a.kind}
              className={cn(
                "flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium ring-1",
                a.severity === "danger" ? "bg-rose-50 text-rose-800 ring-rose-200" : "bg-amber-50 text-amber-900 ring-amber-200",
              )}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" /> {t(`alert.${a.kind}`, { date: a.at ? (a.kind.startsWith("cutoff") ? dateTime(a.at, loc) : date(a.at, loc)) : "", hours: a.hours ?? 0 })}
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader title={t("detail.legs")} description={t("detail.legsHint")} />
          <ol className="divide-y divide-slate-100">
            {legs.map((l, i) => {
              const load = legLoad(l.leg_kind);
              return (
                <li key={l.id} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
                  <span className="bg-brand-gradient grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-bold text-white shadow-md shadow-brand-600/30">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                      {l.pickup_name ?? l.pickup_city ?? "—"} <ArrowRight className="h-3.5 w-3.5 text-slate-400" /> {l.delivery_name ?? l.delivery_city ?? "—"}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      {l.leg_kind && <span>{t(`leg.${l.leg_kind}`)}</span>}
                      {load && <Badge tone={load === "full" ? "brand" : "slate"}>{t(`load.${load}`)}</Badge>}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {l.scheduled_date ? date(l.scheduled_date, loc) : t("detail.noDate")}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <UserRound className="h-3 w-3" /> {l.driver?.full_name ?? t("unassigned")}
                      </span>
                      {l.vehicle && (
                        <span className="inline-flex items-center gap-1">
                          <Truck className="h-3 w-3" /> {l.vehicle.registration}
                        </span>
                      )}
                      {l.price_net != null && <span>{money(Number(l.price_net), ctx.org.currency, loc)}</span>}
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      {l.picked_up_at && `${t("detail.collected")} ${dateTime(l.picked_up_at, loc)}`}
                      {l.delivered_at && ` · ${t("detail.delivered")} ${dateTime(l.delivered_at, loc)}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={l.status as JobStatus} />
                    <Link href={`/app/jobs/${l.id}`} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand-600 hover:bg-brand-50">
                      {l.reference} <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ol>
          {legs.some((l) => !l.driver_id) && move.status !== "cancelled" && (
            <div className="border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
              {t("detail.assignHint")}{" "}
              <Link href="/app/dispatch" className="font-semibold text-brand-600 hover:underline">
                {t("detail.openDispatch")}
              </Link>
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-brand-500" /> {t("eir.title")}
                </span>
              }
              description={t("eir.hint")}
            />
            {(eirs ?? []).length === 0 ? (
              <CardBody className="text-sm text-slate-500">{t("eir.none")}</CardBody>
            ) : (
              <ul className="divide-y divide-slate-100">
                {(eirs ?? []).map((e) => {
                  const leg = legs.find((l) => l.id === e.job_id);
                  return (
                    <li key={e.id} className="space-y-2 px-5 py-3">
                      <div className="flex items-center gap-2 text-sm">
                        {e.condition === "ok" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <ShieldAlert className="h-4 w-4 text-rose-600" />}
                        <span className="font-semibold text-slate-900">{t(`eir.stage.${e.stage}`)}</span>
                        <Badge tone={e.condition === "ok" ? "green" : "red"}>{t(`eir.condition.${e.condition}`)}</Badge>
                      </div>
                      <div className="text-xs text-slate-500">
                        {dateTime(e.created_at, loc)} · {leg?.reference ?? ""} · {t("eir.photos", { n: e.photos.length })}
                        {e.signed_by ? ` · ${t("eir.signedBy", { name: e.signed_by })}` : ""}
                      </div>
                      <div className="flex flex-wrap gap-1.5 [&_button]:h-8 [&_button]:px-2.5 [&_button]:text-xs [&_a]:h-8 [&_a]:px-2.5 [&_a]:text-xs">
                        <DocumentToolbar
                          kind="eir"
                          id={e.id}
                          filename={`EIR-${move.container_no ?? move.reference}-${e.stage}.pdf`}
                          shareable
                          email={{
                            to: cust?.email ?? "",
                            subject: t("eir.emailSubject", { container: label, company }),
                            message: t("eir.emailBody", { container: label, company, stage: t(`eir.stage.${e.stage}`) }),
                          }}
                          whatsapp={{ phone: cust?.phone ?? "", message: t("eir.whatsapp", { container: label, company }) }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Ship className="h-4 w-4 text-brand-500" /> {t("detail.shipping")}
                </span>
              }
            />
            <CardBody>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                {info
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-slate-500">{k}</dt>
                      <dd className="break-words font-medium text-slate-900">{v}</dd>
                    </div>
                  ))}
              </dl>
              {move.notes && <p className="mt-4 whitespace-pre-line rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{move.notes}</p>}
            </CardBody>
          </Card>

          {move.direction !== "one_way" && (
            <Card>
              <CardHeader title={t("detail.waiting")} description={move.live_unload ? t("form.live") : t("form.drop")} />
              <CardBody className="space-y-2 text-sm">
                {det ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{t("detail.atCustomer")}</span>
                      <span className="font-semibold text-slate-900">
                        {t("detail.hours", { n: det.hours })}
                        {det.running && <span className="ml-1 text-amber-600">({t("detail.running")})</span>}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{t("detail.free")}</span>
                      <span className="text-slate-900">{t("detail.hours", { n: Number(move.detention_free_hours) })}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{t("detail.chargeable")}</span>
                      <span className="text-slate-900">{t("detail.hours", { n: det.billableHours })}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold">
                      <span className="text-slate-700">{t("detail.charge")}</span>
                      <span className="text-slate-900">{money(det.charge, ctx.org.currency, loc)}</span>
                    </div>
                    <div className="pt-2">
                      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("claim.title")}</div>
                      <div className="flex flex-wrap gap-1.5 [&_button]:h-8 [&_button]:px-2.5 [&_button]:text-xs [&_a]:h-8 [&_a]:px-2.5 [&_a]:text-xs">
                        <DocumentToolbar
                          kind="claim"
                          id={move.id}
                          filename={`Waiting-time-claim-${move.reference}.pdf`}
                          shareable={move.status !== "cancelled"}
                          email={{
                            to: cust?.email ?? "",
                            subject: t("claim.emailSubject", { ref: move.reference, container: label, company }),
                            message: t("claim.emailBody", { container: label, company, hours: det.billableHours, amount: money(det.charge, ctx.org.currency, loc) }),
                          }}
                          whatsapp={{ phone: cust?.phone ?? "", message: t("claim.whatsapp", { container: label, amount: money(det.charge, ctx.org.currency, loc), company }) }}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-slate-500">{t("detail.notArrived")}</p>
                )}
              </CardBody>
            </Card>
          )}
          <p className="text-center text-xs text-slate-400">{t("detail.status", { status: t(`status.${move.status}`) })}</p>
        </div>
      </div>
    </div>
  );
}
