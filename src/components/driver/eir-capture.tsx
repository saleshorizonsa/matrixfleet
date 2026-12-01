"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import SignaturePad from "signature_pad";
import { Camera, CheckCircle2, ClipboardCheck, Eraser, Loader2, Plus, ShieldAlert, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { addEir } from "@/app/driver/actions";
import { compressImage, randomId } from "./image";
import { getCurrentPosition } from "./gps";
import { cn } from "@/lib/utils";

type Side = "doors" | "front" | "left" | "right" | "roof" | "inside" | "damage";
type Shot = { key: string; side: Side; blob: Blob; url: string; damaged: boolean; note: string };

export interface EirSummary {
  id: string;
  stage: "pickup" | "delivery";
  condition: "ok" | "damaged";
  created_at: string;
}

/**
 * Driver: guided container inspection (EIR) — photos of the doors, front, both sides and roof (inside when
 * empty), damage marks with notes, seal number + photo, name and signature of the person at the gate.
 * Saved with GPS and time as evidence; it cannot be changed afterwards.
 */
export function EirButton({
  jobId,
  orgId,
  stage,
  empty,
  sealNo,
  done,
}: {
  jobId: string;
  orgId: string;
  stage: "pickup" | "delivery";
  empty: boolean;
  sealNo: string | null;
  done: EirSummary | null;
}) {
  const t = useTranslations("driver.eir");
  const [open, setOpen] = React.useState(false);
  if (done) {
    return (
      <div
        className={cn(
          "flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold ring-1",
          done.condition === "ok" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-900 ring-amber-200",
        )}
      >
        {done.condition === "ok" ? <CheckCircle2 className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
        {t(done.condition === "ok" ? "doneOk" : "doneDamaged", { stage: t(`stage.${stage}`) })}
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink-900 font-semibold text-white active:bg-ink-800 dark:bg-white/10 dark:ring-1 dark:ring-white/15"
      >
        <ClipboardCheck className="h-5 w-5" /> {t("start", { stage: t(`stage.${stage}`) })}
      </button>
      {open && <EirSheet jobId={jobId} orgId={orgId} stage={stage} empty={empty} sealNo={sealNo} onClose={() => setOpen(false)} />}
    </>
  );
}

function EirSheet({ jobId, orgId, stage, empty, sealNo, onClose }: { jobId: string; orgId: string; stage: "pickup" | "delivery"; empty: boolean; sealNo: string | null; onClose: () => void }) {
  const t = useTranslations("driver.eir");
  const router = useRouter();
  const sides: Side[] = empty ? ["doors", "front", "left", "right", "roof", "inside"] : ["doors", "front", "left", "right", "roof"];
  const [shots, setShots] = React.useState<Shot[]>([]);
  const [seal, setSeal] = React.useState(sealNo ?? "");
  const [sealPhoto, setSealPhoto] = React.useState<{ blob: Blob; url: string } | null>(null);
  const [name, setName] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [signed, setSigned] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const padRef = React.useRef<SignaturePad | null>(null);

  React.useEffect(() => {
    if (!canvasRef.current) return;
    const canvas = canvasRef.current;
    const pad = new SignaturePad(canvas, { penColor: "#0A1128", minWidth: 1, maxWidth: 2.6 });
    padRef.current = pad;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    canvas.getContext("2d")!.scale(ratio, ratio);
    const onEnd = () => setSigned(!pad.isEmpty());
    pad.addEventListener("endStroke", onEnd);
    return () => {
      pad.removeEventListener("endStroke", onEnd);
      pad.off();
      padRef.current = null;
    };
  }, []);

  const shotsRef = React.useRef(shots);
  React.useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);
  React.useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)), []);

  const addShot = async (side: Side, file: File | undefined) => {
    if (!file) return;
    const blob = await compressImage(file);
    const url = URL.createObjectURL(blob);
    setShots((list) => (side === "damage" ? [...list, { key: randomId(), side, blob, url, damaged: true, note: "" }] : [...list.filter((s) => s.side !== side), { key: randomId(), side, blob, url, damaged: false, note: "" }]));
  };
  const update = (key: string, patch: Partial<Shot>) => setShots((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const missing = sides.filter((s) => !shots.some((x) => x.side === s));
  const anyDamage = shots.some((s) => s.damaged);

  const submit = async () => {
    if (missing.length) return toast.error(t("missingPhotos", { sides: missing.map((s) => t(`side.${s}`)).join(", ") }));
    if (!name.trim()) return toast.error(t("nameRequired"));
    if (!padRef.current || padRef.current.isEmpty()) return toast.error(t("signatureRequired"));
    setBusy(true);
    try {
      const supabase = createClient();
      const base = `${orgId}/${jobId}`;
      const up = async (blob: Blob, name: string, type: string) => {
        const path = `${base}/${name}`;
        const r = await supabase.storage.from("hl-pod").upload(path, blob, { contentType: type, upsert: false });
        if (r.error) throw r.error;
        return path;
      };
      const photos = [];
      for (const s of shots) photos.push({ side: s.side, path: await up(s.blob, `eir-${stage}-${s.side}-${randomId()}.jpg`, "image/jpeg"), damaged: s.damaged, note: s.note.trim() || null });
      const sealPath = sealPhoto ? await up(sealPhoto.blob, `eir-${stage}-seal-${randomId()}.jpg`, "image/jpeg") : null;
      const sigBlob = await (await fetch(padRef.current.toDataURL("image/png"))).blob();
      const sigPath = await up(sigBlob, `eir-${stage}-signature-${randomId()}.png`, "image/png");
      const pos = await getCurrentPosition(6000);
      const r = await addEir(jobId, {
        stage,
        condition: anyDamage ? "damaged" : "ok",
        photos,
        seal: seal.trim() || null,
        sealPhoto: sealPath,
        signedBy: name.trim(),
        signature: sigPath,
        notes: notes.trim() || null,
        lat: pos?.lat ?? null,
        lng: pos?.lng ?? null,
      });
      if (r.result !== "ok") throw new Error(r.result);
      navigator.vibrate?.(60);
      toast.success(t("saved"));
      onClose();
      router.refresh();
    } catch (e) {
      toast.error(t("failed"), { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-surface">
      <div className="flex items-center justify-between bg-gradient-to-r from-ink-950 to-brand-900 px-4 pb-3 pt-[max(env(safe-area-inset-top),12px)] text-white">
        <div>
          <div className="font-bold">{t("title", { stage: t(`stage.${stage}`) })}</div>
          <div className="text-xs text-white/70">{t("progress", { n: sides.length - missing.length, total: sides.length })}</div>
        </div>
        <button type="button" onClick={onClose} aria-label={t("close")} className="rounded-full bg-white/15 p-2">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 pb-32">
        <p className="text-sm text-slate-600">{t("intro")}</p>
        {[...sides, "damage" as Side].map((side) => {
          const list = shots.filter((s) => s.side === side);
          return (
            <section key={side} className="rounded-2xl bg-card p-3 shadow-sm ring-1 ring-slate-200 dark:ring-white/10">
              <div className="mb-2 flex items-center justify-between">
                <div className="font-semibold text-slate-900">
                  {t(`side.${side}`)}
                  {side !== "damage" && !list.length && <span className="ml-2 text-xs font-normal text-rose-600">{t("required")}</span>}
                </div>
                {list.length > 0 && side !== "damage" && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
              </div>
              {list.map((s) => (
                <div key={s.key} className="mb-2 flex gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.url} alt="" className="h-20 w-28 shrink-0 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {side !== "damage" && (
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" checked={s.damaged} onChange={(e) => update(s.key, { damaged: e.target.checked })} className="h-5 w-5 accent-rose-600" />
                        {t("damageHere")}
                      </label>
                    )}
                    {(s.damaged || side === "damage") && (
                      <input
                        value={s.note}
                        onChange={(e) => update(s.key, { note: e.target.value })}
                        placeholder={t("damageNote")}
                        maxLength={300}
                        className="h-10 w-full rounded-lg bg-card px-2.5 text-sm ring-1 ring-rose-300 focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    )}
                  </div>
                </div>
              ))}
              {side === "damage" ? (
                shots.filter((s) => s.side === "damage").length < 4 && <PhotoInput label={t("addDamage")} onFile={(f) => void addShot("damage", f)} />
              ) : (
                <PhotoInput label={list.length ? t("retake") : t("takePhoto")} onFile={(f) => void addShot(side, f)} />
              )}
            </section>
          );
        })}

        <section className="space-y-2 rounded-2xl bg-card p-3 shadow-sm ring-1 ring-slate-200 dark:ring-white/10">
          <div className="font-semibold text-slate-900">{t("sealTitle")}</div>
          <input
            value={seal}
            onChange={(e) => setSeal(e.target.value.toUpperCase())}
            placeholder={t("sealPlaceholder")}
            maxLength={40}
            className="h-12 w-full rounded-xl bg-card px-3 font-mono text-base ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:ring-white/10"
          />
          {sealPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={sealPhoto.url} alt="" className="h-24 w-32 rounded-lg object-cover" />
          ) : null}
          <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-100 text-sm font-semibold text-slate-700">
            <Camera className="h-4 w-4" /> {sealPhoto ? t("retake") : t("sealPhoto")}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const blob = await compressImage(f);
                setSealPhoto({ blob, url: URL.createObjectURL(blob) });
              }}
            />
          </label>
        </section>

        <section className="space-y-2 rounded-2xl bg-card p-3 shadow-sm ring-1 ring-slate-200 dark:ring-white/10">
          <div className="font-semibold text-slate-900">{t("signTitle")}</div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("namePlaceholder")}
            maxLength={120}
            className="h-12 w-full rounded-xl bg-card px-3 text-base ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:ring-white/10"
          />
          <div className="relative rounded-xl ring-1 ring-slate-200">
            <canvas ref={canvasRef} className="signature block h-40 w-full rounded-xl bg-white" />
            {!signed && <span className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-slate-400">{t("signHere")}</span>}
          </div>
          <button
            type="button"
            onClick={() => {
              padRef.current?.clear();
              setSigned(false);
            }}
            className="inline-flex items-center gap-1 text-sm text-slate-500"
          >
            <Eraser className="h-4 w-4" /> {t("clear")}
          </button>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("notesPlaceholder")}
            maxLength={1000}
            className="min-h-[70px] w-full rounded-xl bg-card p-3 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:ring-white/10"
          />
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 bg-card/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.25)] backdrop-blur">
        {anyDamage && (
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-rose-600">
            <ShieldAlert className="h-4 w-4" /> {t("damageSummary", { n: shots.filter((s) => s.damaged).length })}
          </div>
        )}
        <button type="button" onClick={submit} disabled={busy} className="bg-brand-gradient flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-lg font-bold text-white disabled:opacity-60">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />} {t("save")}
        </button>
      </div>
    </div>
  );
}

function PhotoInput({ label, onFile }: { label: string; onFile: (f: File | undefined) => void }) {
  return (
    <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-100 text-sm font-semibold text-slate-700 active:bg-slate-200">
      <Camera className="h-4 w-4" /> {label}
      <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
    </label>
  );
}
