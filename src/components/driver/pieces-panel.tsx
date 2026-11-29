"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2, CircleDashed, Flashlight, Keyboard, Loader2, Plus, ScanLine, TriangleAlert, X } from "lucide-react";
import { addCustomerPiece, scanPiece, type ScanOutcome } from "@/app/driver/actions";
import { cn } from "@/lib/utils";

export interface DriverPiece {
  seq: number;
  code: string;
  status: string;
  external: boolean;
}

type Feedback = { tone: "ok" | "warn" | "bad"; text: string; addCode?: string } | null;

function beep(ok: boolean) {
  try {
    navigator.vibrate?.(ok ? 60 : [80, 60, 80]);
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1200 : 300;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.09 : 0.25));
    o.onended = () => ctx.close();
  } catch {
    /* sound is optional */
  }
}

/**
 * Driver: scan each piece's label at pickup ("collected") and at delivery ("delivered") with the phone camera
 * (QR, Code 128 and the usual retail / logistics barcodes). Unknown codes at pickup can be added as the
 * customer's own barcodes. Manual entry for damaged labels.
 */
export function PiecesPanel({ jobId, stage, initial }: { jobId: string; stage: "collected" | "delivered" | null; initial: DriverPiece[] }) {
  const t = useTranslations("driver.pieces");
  const router = useRouter();
  const [pieces, setPieces] = React.useState(initial);
  const [open, setOpen] = React.useState(false);
  // take fresh server data after a refresh (render-time reset instead of an effect)
  const [source, setSource] = React.useState(initial);
  if (source !== initial) {
    setSource(initial);
    setPieces(initial);
  }

  const done = (p: DriverPiece) => (stage === "delivered" ? p.status === "delivered" : p.status === "collected" || p.status === "delivered");
  const scanned = pieces.filter(done).length;
  if (!pieces.length && stage !== "collected") return null;

  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("title")}</div>
        {pieces.length > 0 && (
          <div className={cn("text-sm font-semibold", scanned === pieces.length ? "text-emerald-700" : "text-slate-700")}>
            {stage ? t(stage === "collected" ? "collectedOf" : "deliveredOf", { n: scanned, total: pieces.length }) : t("total", { total: pieces.length })}
          </div>
        )}
      </div>
      {pieces.length > 0 && (
        <div className="mb-3 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(scanned / pieces.length) * 100}%` }} />
        </div>
      )}
      {stage && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-base font-bold text-white active:bg-brand-700"
        >
          <ScanLine className="h-5 w-5" /> {stage === "collected" ? t("scanPickup") : t("scanDelivery")}
        </button>
      )}
      {!pieces.length && <p className="mt-2 text-xs text-slate-500">{t("noLabels")}</p>}
      {pieces.length > 0 && (
        <ul className="mt-3 grid grid-cols-2 gap-1.5">
          {pieces.map((p) => (
            <li key={p.code} className="flex items-center gap-1.5 truncate rounded-lg bg-slate-50 px-2 py-1.5 font-mono text-xs text-slate-700">
              {done(p) ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" /> : <CircleDashed className="h-3.5 w-3.5 shrink-0 text-slate-300" />}
              <span className="truncate">{p.code}</span>
            </li>
          ))}
        </ul>
      )}
      {open && stage && (
        <Scanner
          jobId={jobId}
          stage={stage}
          pieces={pieces}
          onUpdate={setPieces}
          onClose={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}

function Scanner({
  jobId,
  stage,
  pieces,
  onUpdate,
  onClose,
}: {
  jobId: string;
  stage: "collected" | "delivered";
  pieces: DriverPiece[];
  onUpdate: React.Dispatch<React.SetStateAction<DriverPiece[]>>;
  onClose: () => void;
}) {
  const t = useTranslations("driver.pieces");
  const video = React.useRef<HTMLVideoElement>(null);
  const controls = React.useRef<{ stop: () => void; switchTorch?: (on: boolean) => Promise<void> } | null>(null);
  const last = React.useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const busy = React.useRef(false);
  const [feedback, setFeedback] = React.useState<Feedback>(null);
  const [cameraError, setCameraError] = React.useState(false);
  const [torch, setTorch] = React.useState(false);
  const [torchAvailable, setTorchAvailable] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [manual, setManual] = React.useState("");
  const [showManual, setShowManual] = React.useState(false);

  const scanned = pieces.filter((p) => (stage === "delivered" ? p.status === "delivered" : p.status !== "pending" && p.status !== "missing")).length;

  const apply = React.useCallback(
    (r: ScanOutcome, code: string) => {
      if (r.result === "ok" || r.result === "already") {
        const pc = r.piece;
        onUpdate((list) => {
          const exists = list.some((p) => p.code.toUpperCase() === pc.code.toUpperCase());
          return exists
            ? list.map((p) => (p.code.toUpperCase() === pc.code.toUpperCase() ? { ...p, status: pc.status } : p))
            : [...list, { seq: pc.seq, code: pc.code, status: pc.status, external: true }];
        });
        beep(r.result === "ok");
        setFeedback({ tone: r.result === "ok" ? "ok" : "warn", text: r.result === "ok" ? t("ok", { code: pc.code }) : t("already", { code: pc.code }) });
      } else if (r.result === "unknown") {
        beep(false);
        setFeedback({ tone: "bad", text: t("unknown", { code }), addCode: stage === "collected" ? code : undefined });
      } else {
        beep(false);
        setFeedback({ tone: "bad", text: t.has(`errors.${r.result}`) ? t(`errors.${r.result}`) : t("errors.error") });
      }
    },
    [onUpdate, stage, t],
  );

  const handle = React.useCallback(
    async (raw: string) => {
      const code = raw.trim().slice(0, 80);
      const now = Date.now();
      if (!code || busy.current || (code === last.current.code && now - last.current.at < 2500)) return;
      last.current = { code, at: now };
      busy.current = true;
      setChecking(true);
      try {
        apply(await scanPiece(jobId, code, stage), code);
      } catch {
        setFeedback({ tone: "bad", text: t("errors.error") });
      } finally {
        busy.current = false;
        setChecking(false);
      }
    },
    [apply, jobId, stage, t],
  );

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A, BarcodeFormat.ITF, BarcodeFormat.DATA_MATRIX,
        ]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 });
        if (cancelled || !video.current) return;
        controls.current = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          video.current,
          (result) => {
            if (result) void handle(result.getText());
          },
        );
        if (cancelled) controls.current?.stop();
        else setTorchAvailable(!!controls.current?.switchTorch);
      } catch {
        if (!cancelled) setCameraError(true);
      }
    })();
    return () => {
      cancelled = true;
      controls.current?.stop();
    };
  }, [handle]);

  const addExternal = async (code: string) => {
    const r = await addCustomerPiece(jobId, code);
    apply(r, code);
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-black text-white">
      <div className="flex items-center justify-between px-4 pb-2 pt-[max(env(safe-area-inset-top),12px)]">
        <div>
          <div className="text-sm font-bold">{stage === "collected" ? t("scanPickup") : t("scanDelivery")}</div>
          <div className="text-xs text-white/70">{t("progress", { n: scanned, total: pieces.length })}</div>
        </div>
        <div className="flex items-center gap-2">
          {torchAvailable && (
            <button
              type="button"
              aria-label={t("torch")}
              onClick={async () => {
                await controls.current?.switchTorch?.(!torch).catch(() => undefined);
                setTorch(!torch);
              }}
              className={cn("rounded-full p-2.5", torch ? "bg-amber-400 text-black" : "bg-white/15")}
            >
              <Flashlight className="h-5 w-5" />
            </button>
          )}
          <button type="button" aria-label={t("close")} onClick={onClose} className="rounded-full bg-white/15 p-2.5">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <video ref={video} className="h-full w-full object-cover" muted playsInline />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-48 w-72 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
        </div>
        {cameraError && (
          <div className="absolute inset-x-4 top-4 rounded-xl bg-rose-600 p-3 text-sm">
            <TriangleAlert className="mr-1 inline h-4 w-4" /> {t("cameraError")}
          </div>
        )}
      </div>

      <div className="space-y-2 px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-3">
        {feedback && (
          <div
            className={cn(
              "rounded-xl px-3 py-2.5 text-sm font-semibold",
              feedback.tone === "ok" ? "bg-emerald-500 text-white" : feedback.tone === "warn" ? "bg-amber-400 text-black" : "bg-rose-600 text-white",
            )}
          >
            {feedback.text}
            {feedback.addCode && (
              <button type="button" onClick={() => addExternal(feedback.addCode!)} className="ml-2 inline-flex items-center gap-1 rounded-lg bg-white/20 px-2 py-1 text-xs">
                <Plus className="h-3.5 w-3.5" /> {t("addCustomer")}
              </button>
            )}
          </div>
        )}
        {showManual ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              last.current = { code: "", at: 0 };
              void handle(manual);
              setManual("");
            }}
          >
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder={t("manualPlaceholder")}
              autoCapitalize="characters"
              className="h-12 flex-1 rounded-xl bg-white/10 px-3 font-mono text-base text-white placeholder:text-white/40"
            />
            <button type="submit" className="h-12 rounded-xl bg-white px-4 font-semibold text-black">
              {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : t("enter")}
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setShowManual(true)} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white/10 text-sm">
            <Keyboard className="h-4 w-4" /> {t("manual")}
          </button>
        )}
        <button type="button" onClick={onClose} className="h-12 w-full rounded-xl bg-white font-bold text-black">
          {t("finish")}
        </button>
      </div>
    </div>
  );
}
