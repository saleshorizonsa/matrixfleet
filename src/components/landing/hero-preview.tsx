"use client";
import * as React from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, MapPin, PenLine, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMarket } from "./market";

/**
 * Interactive product preview: a stylised live map of routes with trucks
 * moving along them (pure SVG animateMotion — no map library), plus a mini
 * dispatch feed whose jobs progress through statuses.
 */

type City = { id: string; name: string; x: number; y: number };
type RouteLine = { id: string; d: string; colour: string; dur: string };
type Job = { from: string; to: string; driver: string };
type MapData = { cities: City[]; routes: RouteLine[]; land: string[] };

const EUROPE: MapData = {
  cities: [
    { id: "gla", name: "Glasgow", x: 150, y: 70 },
    { id: "man", name: "Manchester", x: 190, y: 150 },
    { id: "bhm", name: "Birmingham", x: 205, y: 195 },
    { id: "lon", name: "London", x: 250, y: 235 },
    { id: "dub", name: "Dublin", x: 85, y: 150 },
    { id: "par", name: "Paris", x: 300, y: 320 },
    { id: "rtm", name: "Rotterdam", x: 365, y: 220 },
    { id: "fra", name: "Frankfurt", x: 450, y: 285 },
    { id: "waw", name: "Warsaw", x: 610, y: 205 },
    { id: "mad", name: "Madrid", x: 175, y: 470 },
    { id: "lyo", name: "Lyon", x: 345, y: 395 },
  ],
  routes: [
    { id: "r1", d: "M250 235 C 235 205, 215 200, 205 195 S 195 165, 190 150 S 165 95, 150 70", colour: "#22D3EE", dur: "11s" },
    { id: "r2", d: "M250 235 C 270 270, 290 290, 300 320 S 330 370, 345 395", colour: "#5F8EFF", dur: "9s" },
    { id: "r3", d: "M365 220 C 400 240, 430 260, 450 285 S 560 215, 610 205", colour: "#38BDF8", dur: "13s" },
    { id: "r4", d: "M300 320 C 260 380, 220 420, 175 470", colour: "#F59E0B", dur: "10s" },
    { id: "r5", d: "M190 150 C 150 150, 120 150, 85 150", colour: "#22D3EE", dur: "7s" },
    { id: "r6", d: "M250 235 C 290 225, 330 215, 365 220", colour: "#5F8EFF", dur: "6s" },
  ],
  land: [
    "M120 40 C 170 30, 205 70, 215 120 S 270 200, 275 245 S 220 265, 190 250 S 160 200, 150 160 S 110 80, 120 40Z",
    "M60 120 C 95 110, 115 140, 105 175 S 60 190, 50 160Z",
    "M280 300 C 340 250, 420 200, 520 170 S 680 160, 690 230 S 640 360, 560 400 S 420 470, 330 500 S 130 520, 120 450 S 220 350, 280 300Z",
  ],
};

/** Arabian Peninsula, roughly to scale (x = (lon − 34) × 26, y = (32 − lat) × 26). */
const GCC: MapData = {
  cities: [
    { id: "kwi", name: "Kuwait City", x: 363, y: 68 },
    { id: "bah", name: "Manama", x: 436, y: 124 },
    { id: "dmm", name: "Dammam", x: 419, y: 146 },
    { id: "doh", name: "Doha", x: 456, y: 174 },
    { id: "ruh", name: "Riyadh", x: 330, y: 190 },
    { id: "med", name: "Medina", x: 146, y: 195 },
    { id: "jed", name: "Jeddah", x: 135, y: 273 },
    { id: "dxb", name: "Dubai", x: 553, y: 172 },
    { id: "auh", name: "Abu Dhabi", x: 530, y: 204 },
    { id: "mct", name: "Muscat", x: 630, y: 222 },
  ],
  routes: [
    { id: "g1", d: "M330 190 C 360 175, 390 160, 419 146", colour: "#22D3EE", dur: "8s" },
    { id: "g2", d: "M135 273 C 190 250, 270 215, 330 190", colour: "#5F8EFF", dur: "12s" },
    { id: "g3", d: "M553 172 C 575 190, 605 205, 630 222", colour: "#38BDF8", dur: "7s" },
    { id: "g4", d: "M530 204 C 470 215, 400 205, 330 190", colour: "#F59E0B", dur: "11s" },
    { id: "g5", d: "M330 190 C 345 150, 355 110, 363 68", colour: "#22D3EE", dur: "10s" },
    { id: "g6", d: "M419 146 C 430 160, 445 168, 456 174", colour: "#5F8EFF", dur: "6s" },
  ],
  land: [
    "M300 40 C 330 50, 355 55, 368 62 C 390 95, 405 125, 422 142 C 440 150, 452 150, 462 160 C 470 175, 466 190, 458 198 C 490 205, 520 200, 545 182 C 565 165, 585 150, 600 145 C 615 175, 650 200, 690 240 C 680 290, 640 330, 600 370 C 540 410, 470 440, 380 460 C 320 470, 270 465, 235 450 C 200 400, 165 330, 130 280 C 100 220, 70 160, 40 90 C 60 60, 140 45, 210 42 Z",
  ],
};

/** Local lanes per market, shown first in the sample dispatch feed. */
const JOBS: Record<string, Job[]> = {
  GB: [{ from: "London", to: "Glasgow", driver: "Sam K." }, { from: "Manchester", to: "Dublin", driver: "Aoife B." }],
  IE: [{ from: "Dublin", to: "Cork", driver: "Ciarán M." }, { from: "Dublin", to: "Manchester", driver: "Aoife B." }],
  DE: [{ from: "Hamburg", to: "München", driver: "Jonas W." }, { from: "Duisburg", to: "Rotterdam", driver: "Leon S." }],
  AT: [{ from: "Wien", to: "Salzburg", driver: "Lukas H." }, { from: "Linz", to: "München", driver: "Jonas W." }],
  FR: [{ from: "Lyon", to: "Paris", driver: "Hugo M." }, { from: "Paris", to: "Madrid", driver: "Luis G." }],
  ES: [{ from: "Madrid", to: "Barcelona", driver: "Lucía R." }, { from: "Valencia", to: "Lyon", driver: "Pablo S." }],
  IT: [{ from: "Milano", to: "Roma", driver: "Marco B." }, { from: "Torino", to: "Lyon", driver: "Giulia F." }],
  NL: [{ from: "Rotterdam", to: "Frankfurt", driver: "Daan V." }, { from: "Venlo", to: "Antwerpen", driver: "Sanne B." }],
  BE: [{ from: "Antwerpen", to: "Paris", driver: "Wout D." }, { from: "Liège", to: "Köln", driver: "Elise M." }],
  PL: [{ from: "Warszawa", to: "Poznań", driver: "Marta W." }, { from: "Wrocław", to: "Berlin", driver: "Piotr K." }],
  SA: [{ from: "Riyadh", to: "Dammam", driver: "Faisal A." }, { from: "Jeddah", to: "Riyadh", driver: "Omar S." }],
  AE: [{ from: "Dubai", to: "Abu Dhabi", driver: "Rashid M." }, { from: "Jebel Ali", to: "Muscat", driver: "Imran K." }],
  QA: [{ from: "Doha", to: "Mesaieed", driver: "Khalid N." }, { from: "Doha", to: "Riyadh", driver: "Faisal A." }],
  KW: [{ from: "Kuwait City", to: "Shuwaikh Port", driver: "Yousef A." }, { from: "Kuwait City", to: "Dammam", driver: "Hamad R." }],
  BH: [{ from: "Manama", to: "Dammam", driver: "Ali H." }, { from: "Khalifa Bin Salman Port", to: "Riyadh", driver: "Omar S." }],
  OM: [{ from: "Muscat", to: "Sohar", driver: "Salim B." }, { from: "Muscat", to: "Dubai", driver: "Rashid M." }],
};
const DEFAULT_EUROPE: Job[] = [
  { from: "Rotterdam", to: "Warsaw", driver: "Marta W." },
  { from: "Paris", to: "Madrid", driver: "Luis G." },
  { from: "London", to: "Glasgow", driver: "Sam K." },
  { from: "Frankfurt", to: "Lyon", driver: "Nina S." },
];
const DEFAULT_GCC: Job[] = [
  { from: "Riyadh", to: "Dammam", driver: "Faisal A." },
  { from: "Dubai", to: "Abu Dhabi", driver: "Rashid M." },
  { from: "Jeddah", to: "Riyadh", driver: "Omar S." },
  { from: "Doha", to: "Riyadh", driver: "Khalid N." },
];

/** Four sample jobs: the market's own lanes first, topped up from its region. */
function feedFor(code: string, gcc: boolean) {
  const seen = new Set<string>();
  return [...(JOBS[code] ?? []), ...(gcc ? DEFAULT_GCC : DEFAULT_EUROPE)]
    .filter((j) => {
      const k = `${j.from}>${j.to}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 4)
    .map((j, i) => ({ ...j, ref: `JOB-00128${4 + i}` }));
}
const STEPS = ["assigned", "in_transit", "delivered"] as const;
const STEP_STYLE: Record<(typeof STEPS)[number], string> = {
  assigned: "bg-violet-400/15 text-violet-200 ring-violet-300/30",
  in_transit: "bg-amber-400/15 text-amber-200 ring-amber-300/30",
  delivered: "bg-emerald-400/15 text-emerald-200 ring-emerald-300/30",
};

export function HeroPreview() {
  const t = useTranslations("landing.preview");
  const ts = useTranslations("common.status");
  const [tick, setTick] = React.useState(0);
  const [selected, setSelected] = React.useState<string | null>(null);
  const market = useMarket();
  const gcc = market.region === "gcc";
  const map = gcc ? GCC : EUROPE;
  const FEED = React.useMemo(() => feedFor(market.code, gcc), [market.code, gcc]);

  React.useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const id = window.setInterval(() => setTick((x) => x + 1), 2200);
    return () => window.clearInterval(id);
  }, []);

  const delivered = 37 + Math.floor(tick / 2);

  return (
    <div className="glow relative overflow-hidden rounded-3xl bg-ink-900/80 ring-1 ring-white/10 backdrop-blur">
      {/* window chrome */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
        </div>
        <div className="flex items-center gap-2 text-xs text-white/50">
          <span className="relative inline-flex h-2 w-2 text-lime-signal">
            <span className="pulse-ring relative inline-flex h-2 w-2 rounded-full bg-lime-signal" />
          </span>
          {t("live")}
        </div>
        <div className="hidden text-xs text-white/40 sm:block">app.matrixfleet.com/tracking</div>
      </div>

      <div className="grid lg:grid-cols-[1fr_280px]">
        {/* map */}
        <div className="relative min-h-[300px] sm:min-h-[380px]">
          <svg viewBox="0 0 700 520" className="absolute inset-0 h-full w-full" role="img" aria-label={t("mapLabel")}>
            <defs>
              <radialGradient id="hp-land" cx="40%" cy="40%" r="70%">
                <stop offset="0%" stopColor="#1B2A5A" />
                <stop offset="100%" stopColor="#0A1128" />
              </radialGradient>
              <pattern id="hp-dots" width="14" height="14" patternUnits="userSpaceOnUse">
                <circle cx="1.5" cy="1.5" r="1.1" fill="#ffffff" opacity="0.07" />
              </pattern>
            </defs>
            <rect width="700" height="520" fill="url(#hp-land)" />
            <rect width="700" height="520" fill="url(#hp-dots)" />
            {/* stylised coastlines */}
            {map.land.map((d, i) => (
              <path key={i} d={d} fill="#ffffff" opacity="0.05" />
            ))}

            {map.routes.map((r) => (
              <g key={r.id}>
                <path d={r.d} stroke={r.colour} strokeOpacity="0.18" strokeWidth="6" fill="none" strokeLinecap="round" />
                <path d={r.d} stroke={r.colour} strokeOpacity="0.7" strokeWidth="1.6" strokeDasharray="4 7" fill="none" strokeLinecap="round" />
                <g>
                  <circle r="9" fill={r.colour} opacity="0.25">
                    <animateMotion dur={r.dur} repeatCount="indefinite" path={r.d} />
                  </circle>
                  <circle r="4.5" fill={r.colour} stroke="#0A1128" strokeWidth="2">
                    <animateMotion dur={r.dur} repeatCount="indefinite" path={r.d} />
                  </circle>
                </g>
              </g>
            ))}

            {map.cities.map((c) => (
              <g
                key={c.id}
                className="cursor-pointer"
                onMouseEnter={() => setSelected(c.id)}
                onMouseLeave={() => setSelected(null)}
                onClick={() => setSelected((s) => (s === c.id ? null : c.id))}
              >
                <circle cx={c.x} cy={c.y} r={selected === c.id ? 7 : 4} fill="#fff" opacity={selected === c.id ? 1 : 0.85} style={{ transition: "r .2s" }} />
                <text x={c.x + 9} y={c.y + 4} fill="#fff" fontSize="12" opacity={selected === c.id ? 1 : 0.55} fontFamily="inherit">
                  {c.name}
                </text>
              </g>
            ))}
          </svg>

          {/* floating KPI chips */}
          <div className="absolute left-4 top-4 flex flex-wrap gap-2">
            <div className="rounded-xl bg-ink-950/70 px-3 py-2 ring-1 ring-white/10 backdrop-blur">
              <div className="text-[10px] uppercase tracking-wider text-white/40">{t("onRoad")}</div>
              <div className="font-display text-lg font-bold text-white">
                6 <span className="text-xs font-medium text-lime-signal">{t("vehicles")}</span>
              </div>
            </div>
            <div className="rounded-xl bg-ink-950/70 px-3 py-2 ring-1 ring-white/10 backdrop-blur">
              <div className="text-[10px] uppercase tracking-wider text-white/40">{t("deliveredToday")}</div>
              <div className="font-display text-lg font-bold tabular-nums text-white">{delivered}</div>
            </div>
          </div>

          {/* POD toast */}
          <div
            key={tick % FEED.length}
            className="animate-fade-up absolute bottom-4 left-4 right-4 flex items-center gap-3 rounded-2xl bg-white/95 p-3 shadow-xl sm:right-auto sm:w-72"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-600">
              <PenLine className="h-5 w-5" />
            </div>
            <div className="min-w-0 text-sm">
              <div className="font-semibold text-slate-900">{t("podReceived")}</div>
              <div className="truncate text-slate-500">
                {FEED[tick % FEED.length].ref} · {t("signedBy", { name: FEED[tick % FEED.length].driver })}
              </div>
            </div>
            <CheckCircle2 className="ml-auto h-5 w-5 shrink-0 text-emerald-500" />
          </div>
        </div>

        {/* dispatch feed */}
        <div className="hidden border-l border-white/10 p-4 lg:block">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-xs font-semibold uppercase tracking-wider text-white/40">{t("todaysJobs")}</div>
            <Truck className="h-4 w-4 text-white/30" />
          </div>
          <ul className="space-y-2.5">
            {FEED.map((job, i) => {
              const step = STEPS[(i + tick) % STEPS.length];
              return (
                <li key={job.ref} className="rounded-xl bg-white/[0.04] p-3 ring-1 ring-white/10 transition hover:bg-white/[0.07]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-white/45">{job.ref}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 transition-colors duration-500", STEP_STYLE[step])}>
                      {ts(step)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-white">
                    <MapPin className="h-3.5 w-3.5 text-white/40" />
                    {job.from} → {job.to}
                  </div>
                  <div className="mt-1 text-xs text-white/45">{job.driver}</div>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-lime-signal transition-all duration-700"
                      style={{ width: step === "assigned" ? "12%" : step === "in_transit" ? "58%" : "100%" }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
