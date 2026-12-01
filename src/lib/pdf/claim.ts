import "server-only";
import { PDFDocument, type PDFImage, type PDFPage } from "pdf-lib";
import { embedFonts } from "./fonts";
import { A4, C, box, drawFit, embedImage, hline, rightText, text } from "./draw";
import { formatContainerNo } from "@/lib/containers";

export interface ClaimEvent {
  at: string;
  label: string;
  job: string;
  lat: number | null;
  lng: number | null;
}

export interface ClaimPdfInput {
  company: string;
  customer: string;
  currency: string;
  timeZone: string;
  move: { reference: string; container_no: string | null; container_size: string; booking_ref: string | null; bl_no: string | null; live_unload: boolean };
  arrival: { at: string; lat: number | null; lng: number | null; place: string } | null;
  departure: { at: string; lat: number | null; lng: number | null } | null;
  hours: number;
  freeHours: number;
  billableHours: number;
  rate: number;
  charge: number;
  events: ClaimEvent[];
  evidence: { label: string; bytes: Uint8Array | null }[];
  podSignedBy: string | null;
}

const M = 40;

/** Waiting-time (detention) claim: the facts, the GPS-stamped timeline and photo evidence in one PDF. */
export async function buildClaimPdf(i: ClaimPdfInput) {
  const doc = await PDFDocument.create();
  const { regular, bold } = await embedFonts(doc);
  doc.setTitle(`Waiting time claim ${i.move.reference}`);
  doc.setCreator("MatrixFleet · Matrix Infotech Ltd");
  const W = A4.w - 2 * M;
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: i.timeZone }).format(new Date(iso));
  const money = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: i.currency }).format(n);
  const gps = (lat: number | null, lng: number | null) => (lat != null && lng != null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : "—");
  const pages: PDFPage[] = [];
  const newPage = () => {
    const p = doc.addPage([A4.w, A4.h]);
    p.drawRectangle({ x: 0, y: A4.h - 6, width: A4.w, height: 6, color: C.brand });
    pages.push(p);
    return p;
  };

  let page = newPage();
  let y = A4.h - M;
  text(page, i.company, M, y, { font: bold, size: 14, color: C.ink, maxWidth: W * 0.55 });
  rightText(page, "WAITING TIME CLAIM", M + W, y, bold, 14, C.ink);
  rightText(page, `${i.move.reference}${i.move.container_no ? ` · ${formatContainerNo(i.move.container_no)}` : ""}`, M + W, y - 18, regular, 9, C.muted);
  y -= 46;
  text(page, "TO", M, y, { font: bold, size: 7.5, color: C.brand });
  text(page, i.customer, M, y - 11, { font: bold, size: 11, color: C.ink });
  const refs = [i.move.booking_ref && `Booking ${i.move.booking_ref}`, i.move.bl_no && `B/L ${i.move.bl_no}`, `${/^\d+$/.test(i.move.container_size) ? i.move.container_size + "'" : i.move.container_size} container`].filter(Boolean).join(" · ");
  text(page, refs, M, y - 26, { font: regular, size: 9, color: C.text });
  y -= 50;

  // summary
  const rows: [string, string][] = [
    ["Arrived at customer", i.arrival ? `${fmt(i.arrival.at)} · GPS ${gps(i.arrival.lat, i.arrival.lng)}` : "—"],
    ["Container left", i.departure ? `${fmt(i.departure.at)} · GPS ${gps(i.departure.lat, i.departure.lng)}` : "still at customer"],
    ["Mode", i.move.live_unload ? "Live unload / load (driver waiting)" : "Drop and collect later"],
    ["Time at customer", `${i.hours} h`],
    ["Free time agreed", `${i.freeHours} h`],
    ["Chargeable (each started hour)", `${i.billableHours} h × ${money(i.rate)}`],
  ];
  box(page, M, y, W, rows.length * 17 + 46, { fill: C.soft });
  let sy = y - 12;
  for (const [k, v] of rows) {
    text(page, k, M + 12, sy, { font: regular, size: 9, color: C.muted });
    text(page, v, M + 175, sy, { font: bold, size: 9, color: C.ink, maxWidth: W - 190 });
    sy -= 17;
  }
  box(page, M + W - 230, sy - 4, 218, 26, { fill: C.ink });
  text(page, "Amount claimed", M + W - 220, sy - 12, { font: bold, size: 10, color: C.white });
  rightText(page, money(i.charge), M + W - 20, sy - 11, bold, 12, C.lime);
  y = sy - 40;

  // timeline
  text(page, "TIMELINE (recorded automatically by the driver app)", M, y, { font: bold, size: 7.5, color: C.brand });
  y -= 14;
  for (const e of i.events) {
    if (y < 80) {
      page = newPage();
      y = A4.h - M;
    }
    text(page, fmt(e.at), M, y, { font: regular, size: 8.5, color: C.muted });
    text(page, e.label, M + 120, y, { font: bold, size: 8.5, color: C.ink, maxWidth: 230 });
    text(page, e.job, M + 355, y, { font: regular, size: 8, color: C.muted });
    rightText(page, gps(e.lat, e.lng), M + W, y, regular, 8, C.muted);
    y -= 13;
    hline(page, M, M + W, y + 3, C.line, 0.3);
  }
  y -= 10;

  // evidence photos
  const imgs: { label: string; img: PDFImage | null }[] = [];
  for (const e of i.evidence) imgs.push({ label: e.label, img: e.bytes ? await embedImage(doc, e.bytes) : null });
  if (imgs.length) {
    if (y < 220) {
      page = newPage();
      y = A4.h - M;
    }
    text(page, "PHOTO EVIDENCE", M, y, { font: bold, size: 7.5, color: C.brand });
    y -= 14;
    const cw = (W - 24) / 3;
    const ch = 120;
    imgs.forEach((im, n) => {
      const col = n % 3;
      if (col === 0 && n > 0) y -= ch + 26;
      if (col === 0 && y - ch < 60) {
        page = newPage();
        y = A4.h - M;
      }
      const x = M + col * (cw + 12);
      if (im.img) drawFit(page, im.img, x, y, cw, ch);
      text(page, im.label, x, y - ch - 4, { font: regular, size: 7.5, color: C.muted, maxWidth: cw });
    });
    y -= ch + 30;
  }
  if (i.podSignedBy) {
    if (y < 70) {
      page = newPage();
      y = A4.h - M;
    }
    text(page, `Delivery signed by: ${i.podSignedBy}`, M, y, { font: regular, size: 9, color: C.text });
  }

  pages.forEach((p, n) => {
    hline(p, M, A4.w - M, 34);
    text(p, "Times and GPS positions come from the driver's phone in MatrixFleet and cannot be edited.", M, 26, { font: regular, size: 7, color: C.muted, maxWidth: W - 90 });
    rightText(p, `Page ${n + 1}/${pages.length}`, A4.w - M, 26, regular, 7, C.muted);
  });
  return doc.save();
}

