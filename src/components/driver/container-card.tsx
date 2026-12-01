"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Container, KeyRound, Loader2, Ship, Timer } from "lucide-react";
import { setContainerSeal } from "@/app/driver/actions";

export interface DriverContainer {
  container_no: string | null;
  size: string;
  type: string;
  load: "full" | "empty" | null;
  seal_no: string | null;
  release_no: string | null;
  booking_ref: string | null;
  bl_no: string | null;
  shipping_line: string | null;
  vessel: string | null;
  cutoff: string | null;
}

/** Driver view of the container on this leg: big container number, seal (editable), release / PIN, references. */
export function ContainerCard({ jobId, c, canEditSeal }: { jobId: string; c: DriverContainer; canEditSeal: boolean }) {
  const t = useTranslations("driver.container");
  const router = useRouter();
  const [seal, setSeal] = React.useState(c.seal_no ?? "");
  const [pending, start] = React.useTransition();
  const no = (c.container_no ?? "").replace(/^([A-Z]{4})(\d{6})(\d)$/, "$1 $2 $3");

  const save = () =>
    start(async () => {
      const r = await setContainerSeal(jobId, seal);
      if (r.result === "ok") {
        toast.success(t("sealSaved"));
        router.refresh();
      } else toast.error(t.has(`errors.${r.result}`) ? t(`errors.${r.result}`) : t("errors.error"));
    });

  return (
    <section className="overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-slate-200 dark:ring-white/10">
      <div className="bg-gradient-to-r from-ink-900 to-brand-900 px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-white/60">
          <span className="flex items-center gap-1.5">
            <Container className="h-4 w-4" /> {t("title")}
          </span>
          {c.load && <span className="rounded-full bg-lime-signal px-2 py-0.5 text-[11px] text-ink-900">{t(`load.${c.load}`)}</span>}
        </div>
        <div className="mt-1 font-mono text-2xl font-extrabold tracking-wide">{no || t("noNumber")}</div>
        <div className="text-sm text-white/70">
          {c.size}′ · {t(`type.${c.type}`)}
        </div>
      </div>
      <div className="space-y-3 p-4 text-sm">
        {c.release_no && (
          <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200">
            <KeyRound className="h-4 w-4 shrink-0" />
            <span>
              {t("release")}: <span className="font-mono font-bold">{c.release_no}</span>
            </span>
          </div>
        )}
        {c.cutoff && (
          <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-rose-800 ring-1 ring-rose-200">
            <Timer className="h-4 w-4 shrink-0" /> {t("cutoff", { at: c.cutoff })}
          </div>
        )}
        <dl className="grid grid-cols-2 gap-2">
          {[
            [t("booking"), c.booking_ref],
            [t("bl"), c.bl_no],
            [t("line"), c.shipping_line],
            [t("vessel"), c.vessel],
          ]
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 px-3 py-2">
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">{k}</dt>
                <dd className="truncate font-semibold text-slate-900">{v}</dd>
              </div>
            ))}
        </dl>
        <div>
          <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <Ship className="h-3.5 w-3.5" /> {t("seal")}
          </label>
          {canEditSeal ? (
            <div className="flex gap-2">
              <input
                value={seal}
                onChange={(e) => setSeal(e.target.value.toUpperCase())}
                placeholder={t("sealPlaceholder")}
                maxLength={40}
                autoCapitalize="characters"
                className="h-12 flex-1 rounded-xl bg-card px-3 font-mono text-base text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:ring-white/10"
              />
              <button
                type="button"
                onClick={save}
                disabled={pending || !seal.trim() || seal === (c.seal_no ?? "")}
                className="bg-brand-gradient h-12 rounded-xl px-4 font-semibold text-white disabled:opacity-50"
              >
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("saveSeal")}
              </button>
            </div>
          ) : (
            <div className="font-mono text-base font-semibold text-slate-900">{c.seal_no || "—"}</div>
          )}
        </div>
      </div>
    </section>
  );
}
