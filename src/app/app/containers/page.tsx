import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, Anchor, Container, MapPin, Plus, Search } from "lucide-react";
import { requireOffice } from "@/lib/auth";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Table, TBody, THead, TR } from "@/components/ui";
import { STATE_TONE, containerState, formatContainerNo, moveAlerts } from "@/lib/containers";
import { effectiveStatus, loadMoves } from "@/lib/containers-data";
import { date, intlLocale } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Containers" };

const TABS = ["active", "alerts", "completed", "all"] as const;

export default async function ContainersPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireOffice();
  const t = await getTranslations("containers");
  const loc = intlLocale(await getLocale());
  const tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as (typeof TABS)[number]) : "active";
  const q = (sp.q ?? "").trim().toUpperCase().slice(0, 40);

  const rows = (await loadMoves(ctx)).map(({ move, legs }) => {
    const status = effectiveStatus(move, legs);
    const m = { ...move, status };
    return { move: m, legs, state: containerState(m, legs), alerts: moveAlerts(m, legs) };
  });
  const matches = (r: (typeof rows)[number]) =>
    !q ||
    [r.move.reference, r.move.container_no, r.move.booking_ref, r.move.bl_no, r.move.customer?.name, r.move.seal_no]
      .filter(Boolean)
      .some((v) => String(v).toUpperCase().includes(q));
  const inTab = (r: (typeof rows)[number]) =>
    tab === "all" ? true : tab === "completed" ? r.move.status === "completed" : tab === "alerts" ? r.alerts.length > 0 : r.move.status === "planned" || r.move.status === "active";
  const list = rows.filter((r) => matches(r) && inTab(r));
  const counts = Object.fromEntries(TABS.map((k) => [k, rows.filter((r) => (k === "all" ? true : k === "completed" ? r.move.status === "completed" : k === "alerts" ? r.alerts.length > 0 : r.move.status === "planned" || r.move.status === "active")).length]));

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <>
            <LinkButton href="/app/containers/locations" variant="secondary">
              <Anchor className="h-4 w-4" /> {t("locations")}
            </LinkButton>
            <LinkButton href="/app/containers/new">
              <Plus className="h-4 w-4" /> {t("new")}
            </LinkButton>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((k) => (
            <Link
              key={k}
              href={`/app/containers?tab=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-medium transition",
                tab === k ? "bg-brand-gradient text-white shadow-md shadow-brand-600/25" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              {k === "alerts" && <AlertTriangle className="h-3.5 w-3.5" />}
              {t(`tabs.${k}`)}
              <span className={cn("rounded-full px-1.5 text-xs tabular-nums", tab === k ? "bg-white/20" : "bg-slate-100 text-slate-500")}>{counts[k]}</span>
            </Link>
          ))}
        </div>
        <form className="relative w-full lg:w-80">
          <input type="hidden" name="tab" value={tab} />
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            name="q"
            defaultValue={q}
            placeholder={t("search")}
            className="h-10 w-full rounded-xl bg-card pl-9 pr-3 text-sm text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:ring-white/10"
          />
        </form>
      </div>

      <Card className="overflow-hidden">
        {list.length === 0 ? (
          <EmptyState
            icon={<Container className="h-6 w-6" />}
            title={t("empty.title")}
            description={t("empty.text")}
            action={
              <LinkButton href="/app/containers/new">
                <Plus className="h-4 w-4" /> {t("new")}
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <th>{t("cols.container")}</th>
                <th>{t("cols.direction")}</th>
                <th>{t("cols.customer")}</th>
                <th>{t("cols.where")}</th>
                <th>{t("cols.legs")}</th>
                <th>{t("cols.refs")}</th>
              </tr>
            </THead>
            <TBody>
              {list.map(({ move, legs, state, alerts }) => (
                <TR key={move.id}>
                  <td>
                    <Link href={`/app/containers/${move.id}`} className="group block">
                      <div className="font-mono text-sm font-bold text-slate-900 group-hover:text-brand-600">
                        {move.container_no ? formatContainerNo(move.container_no) : t("noNumber")}
                      </div>
                      <div className="text-xs text-slate-500">
                        {move.reference} · {t(`size.${move.container_size}`)}
                        {move.container_type !== "dry" ? ` · ${t(`type.${move.container_type}`)}` : ""}
                      </div>
                    </Link>
                  </td>
                  <td>
                    <Badge tone={move.direction === "import" ? "sky" : move.direction === "export" ? "violet" : "slate"}>{t(`direction.${move.direction}`)}</Badge>
                  </td>
                  <td className="text-slate-700">{move.customer?.name ?? "—"}</td>
                  <td>
                    <Badge tone={STATE_TONE[state]}>{t(`state.${state}`)}</Badge>
                    {alerts.map((a) => (
                      <div key={a.kind} className={cn("mt-1 flex items-center gap-1 text-xs font-medium", a.severity === "danger" ? "text-rose-600" : "text-amber-700")}>
                        <AlertTriangle className="h-3 w-3" />
                        {t(`alert.${a.kind}`, { date: a.at ? date(a.at, loc) : "", hours: a.hours ?? 0 })}
                      </div>
                    ))}
                  </td>
                  <td className="text-xs text-slate-600">
                    {legs.map((l) => (
                      <div key={l.id} className="flex items-center gap-1.5">
                        <MapPin className="h-3 w-3 text-slate-400" />
                        <span className="truncate">
                          {l.pickup_name ?? l.pickup_city ?? "—"} → {l.delivery_name ?? l.delivery_city ?? "—"}
                        </span>
                        <span className="text-slate-400">· {l.driver?.full_name ?? t("unassigned")}</span>
                      </div>
                    ))}
                  </td>
                  <td className="text-xs text-slate-500">
                    {move.booking_ref && <div>{t("bookingShort", { ref: move.booking_ref })}</div>}
                    {move.bl_no && <div>{t("blShort", { ref: move.bl_no })}</div>}
                    {move.shipping_line && <div>{move.shipping_line}</div>}
                  </td>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
