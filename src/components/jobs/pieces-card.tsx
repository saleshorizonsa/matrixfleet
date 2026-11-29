"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Barcode, Loader2, Printer, ScanLine } from "lucide-react";
import { setPieceCount, setPieceStatus } from "@/app/app/jobs/pieces-actions";
import { Button, Card, CardBody, CardHeader, Input, Select, buttonClass } from "@/components/ui";
import type { JobPiece, PieceStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const TONE: Record<PieceStatus, string> = {
  pending: "bg-slate-100 text-slate-600",
  collected: "bg-sky-50 text-sky-700",
  delivered: "bg-emerald-50 text-emerald-700",
  missing: "bg-rose-50 text-rose-700",
  damaged: "bg-amber-50 text-amber-800",
};

/** Office: number of pieces, label printing (A4 sheet / 4×6 thermal) and piece-level scan status. */
export function PiecesCard({
  jobId,
  pieces,
  suggested,
  canEdit,
  closed,
  fmt,
}: {
  jobId: string;
  pieces: JobPiece[];
  suggested: number;
  canEdit: boolean;
  closed: boolean;
  fmt: Record<string, string>;
}) {
  const t = useTranslations("jobs.pieces");
  const router = useRouter();
  const labelled = pieces.filter((p) => !p.external).length;
  const [count, setCount] = React.useState(String(labelled || suggested || 1));
  const [skip, setSkip] = React.useState("0");
  const [pending, start] = React.useTransition();
  const collected = pieces.filter((p) => p.status === "collected" || p.status === "delivered").length;
  const delivered = pieces.filter((p) => p.status === "delivered").length;
  const problems = pieces.filter((p) => p.status === "missing" || p.status === "damaged").length;

  const save = () =>
    start(async () => {
      const r = await setPieceCount(jobId, Number(count));
      if (r.ok) {
        toast.success(t("saved"));
        router.refresh();
      } else toast.error(t.has(`errors.${r.error}`) ? t(`errors.${r.error}`) : t("errors.generic"));
    });

  const changeStatus = (id: string, status: PieceStatus) =>
    start(async () => {
      const r = await setPieceStatus(id, status);
      if (!r.ok) toast.error(t("errors.generic"));
      router.refresh();
    });

  const labelUrl = (format: "a4" | "4x6", piece?: string) =>
    `/api/pdf/labels/${jobId}?format=${format}${format === "a4" && skip !== "0" ? `&skip=${skip}` : ""}${piece ? `&piece=${piece}` : ""}`;

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Barcode className="h-4 w-4 text-brand-500" /> {t("title")}
          </span>
        }
        description={t("hint")}
      />
      <CardBody className="space-y-4 text-sm">
        {pieces.length > 0 && (
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              [t("collected"), `${collected}/${pieces.length}`],
              [t("delivered"), `${delivered}/${pieces.length}`],
              [t("problems"), String(problems)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 py-2">
                <div className="text-[11px] uppercase tracking-wide text-slate-500">{k}</div>
                <div className={cn("font-semibold", k === t("problems") && problems > 0 ? "text-rose-600" : "text-slate-900")}>{v}</div>
              </div>
            ))}
          </div>
        )}

        {canEdit && !closed && (
          <div className="flex items-end gap-2">
            <label className="flex-1">
              <span className="mb-1 block text-xs font-medium text-slate-600">{t("count")}</span>
              <Input type="number" min={1} max={500} value={count} onChange={(e) => setCount(e.target.value)} />
            </label>
            <Button onClick={save} disabled={pending || !Number(count)}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />} {labelled ? t("update") : t("create")}
            </Button>
          </div>
        )}

        {pieces.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <a href={labelUrl("a4")} target="_blank" rel="noreferrer" className={buttonClass("secondary", "md")}>
                <Printer className="h-4 w-4" /> {t("printA4")}
              </a>
              <a href={labelUrl("4x6")} target="_blank" rel="noreferrer" className={buttonClass("secondary", "md")}>
                <Printer className="h-4 w-4" /> {t("print4x6")}
              </a>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-500">
              {t("skip")}
              <Select value={skip} onChange={(e) => setSkip(e.target.value)} className="h-8 w-20 text-xs">
                {Array.from({ length: 8 }, (_, i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </Select>
            </label>
          </div>
        )}

        {pieces.length > 0 && (
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">
            {pieces.map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2">
                <span className="w-8 text-xs font-semibold text-slate-400">{p.seq}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-xs text-slate-800">{p.code}</span>
                  <span className="block text-[11px] text-slate-400">
                    {p.external ? `${t("customerBarcode")} · ` : ""}
                    {p.delivered_at ? fmt[`d-${p.id}`] : p.collected_at ? fmt[`c-${p.id}`] : ""}
                  </span>
                </span>
                {canEdit ? (
                  <Select
                    value={p.status}
                    disabled={pending}
                    onChange={(e) => changeStatus(p.id, e.target.value as PieceStatus)}
                    className={cn("h-8 w-36 border-0 text-xs font-medium", TONE[p.status])}
                  >
                    {(["pending", "collected", "delivered", "missing", "damaged"] as PieceStatus[]).map((s) => (
                      <option key={s} value={s}>
                        {t(`status.${s}`)}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", TONE[p.status])}>{t(`status.${p.status}`)}</span>
                )}
                {!p.external && (
                  <a href={labelUrl("4x6", p.id)} target="_blank" rel="noreferrer" title={t("reprint")} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                    <Printer className="h-3.5 w-3.5" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
