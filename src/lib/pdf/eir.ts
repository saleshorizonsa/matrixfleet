import "server-only";
import { PDFDocument, rgb, type PDFImage, type PDFPage } from "pdf-lib";
import { embedFonts } from "./fonts";
import { A4, C, box, drawFit, embedImage, hline, rightText, text } from "./draw";
import { formatContainerNo } from "@/lib/containers";

export interface EirPdfInput {
  company: string;
  eir: {
    id: string;
    stage: "pickup" | "delivery";
    condition: "ok" | "damaged";
    seal_no: string | null;
    signed_by: string | null;
    notes: string | null;
    lat: number | null;
    lng: number | null;
    created_at: string;
  };
  move: { reference: string; container_no: string | null; container_size: string; container_type: string; shipping_line: string | null; booking_ref: string | null; bl_no: string | null };
  job: { reference: string; from: string; to: string };
  driver: string | null;
  vehicle: string | null;
  photos: { side: string; damaged: boolean; note: string | null; bytes: Uint8Array | null }[];
  sealPhoto: Uint8Array | null;
  signature: Uint8Array | null;
  timeZone: string;
}

const SIDE: Record<string, string> = { doors: "Doors (rear)", front: "Front", left: "Left side", right: "Right side", roof: "Roof", inside: "Inside", damage: "Damage close-up" };
const M = 40;
const RED = rgb(0.86, 0.15, 0.27);
const GREEN = rgb(0.02, 0.59, 0.41);

/** Container interchange receipt (EIR) with all inspection photos, damage notes, seal, signature, time and GPS. */
export async function buildEirPdf(i: EirPdfInput) {
  const doc = await PDFDocument.create();
  const { regular, bold } = await embedFonts(doc);
  doc.setTitle(`EIR ${i.move.container_no ?? i.move.reference}`);
  doc.setCreator("MatrixFleet · Matrix Infotech Ltd");
  const W = A4.w - 2 * M;
  const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: i.timeZone }).format(new Date(i.eir.created_at));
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
  rightText(page, "CONTAINER INTERCHANGE RECEIPT", M + W, y, bold, 12, C.ink);
  rightText(page, `EIR · ${i.eir.stage === "pickup" ? "Pickup / gate-out" : "Delivery / gate-in"}`, M + W, y - 16, regular, 9, C.muted);
  y -= 44;

  // container block
  box(page, M, y, W, 92, { fill: C.soft });
  text(page, "CONTAINER", M + 12, y - 10, { font: bold, size: 7.5, color: C.brand });
  text(page, i.move.container_no ? formatContainerNo(i.move.container_no) : "—", M + 12, y - 22, { font: bold, size: 22, color: C.ink });
  text(page, `${/^\d+$/.test(i.move.container_size) ? i.move.container_size + "'" : i.move.container_size} · ${i.move.container_type.replace("_", " ")}`, M + 12, y - 50, { font: regular, size: 10, color: C.text });
  const facts: [string, string | null][] = [
    ["Move", i.move.reference],
    ["Job", i.job.reference],
    ["Seal", i.eir.seal_no],
    ["Line", i.move.shipping_line],
    ["Booking", i.move.booking_ref],
    ["B/L", i.move.bl_no],
  ];
  let fy = y - 12;
  for (const [k, v] of facts.filter(([, v]) => v)) {
    text(page, k, M + W * 0.52, fy, { font: regular, size: 8.5, color: C.muted });
    text(page, v!, M + W * 0.64, fy, { font: bold, size: 8.5, color: C.ink, maxWidth: W * 0.35 });
    fy -= 13;
  }
  y -= 104;

  // condition + where / when
  const damaged = i.eir.condition === "damaged";
  box(page, M, y, W, 30, { fill: damaged ? rgb(1, 0.93, 0.94) : rgb(0.92, 0.98, 0.95) });
  text(page, damaged ? "DAMAGE NOTED" : "CONDITION OK — NO DAMAGE NOTED", M + 12, y - 9, { font: bold, size: 12, color: damaged ? RED : GREEN });
  y -= 42;
  const meta: [string, string][] = [
    ["Date and time", when],
    ["Location (GPS)", i.eir.lat != null && i.eir.lng != null ? `${i.eir.lat.toFixed(5)}, ${i.eir.lng.toFixed(5)}` : "not available"],
    ["Route", `${i.job.from} → ${i.job.to}`],
    ["Driver / vehicle", [i.driver, i.vehicle].filter(Boolean).join(" · ") || "—"],
  ];
  for (const [k, v] of meta) {
    text(page, k, M, y, { font: regular, size: 9, color: C.muted });
    text(page, v, M + 110, y, { font: bold, size: 9, color: C.ink, maxWidth: W - 110 });
    y -= 14;
  }
  if (i.eir.notes) {
    y -= 4;
    y = text(page, `Notes: ${i.eir.notes}`, M, y, { font: regular, size: 9, color: C.text, maxWidth: W, lineHeight: 12 }) - 6;
  }
  y -= 8;

  // photos: 2 per row
  const cellW = (W - 12) / 2;
  const cellH = 170;
  const images: { label: string; damaged: boolean; note: string | null; img: PDFImage | null }[] = [];
  for (const p of i.photos) images.push({ label: SIDE[p.side] ?? p.side, damaged: p.damaged || p.side === "damage", note: p.note, img: p.bytes ? await embedImage(doc, p.bytes) : null });
  if (i.sealPhoto) images.push({ label: "Seal", damaged: false, note: i.eir.seal_no, img: await embedImage(doc, i.sealPhoto) });
  for (let n = 0; n < images.length; n++) {
    const col = n % 2;
    if (col === 0 && y - cellH - 30 < 60) {
      page = newPage();
      y = A4.h - M;
    }
    const x = M + col * (cellW + 12);
    const im = images[n];
    text(page, im.label.toUpperCase(), x, y, { font: bold, size: 7.5, color: im.damaged ? RED : C.brand });
    if (im.img) drawFit(page, im.img, x, y - 12, cellW, cellH);
    else box(page, x, y - 12, cellW, cellH, { fill: C.soft });
    if (im.damaged && im.note) text(page, `Damage: ${im.note}`, x, y - cellH - 16, { font: regular, size: 8, color: RED, maxWidth: cellW, maxLines: 2 });
    if (col === 1 || n === images.length - 1) y -= cellH + 34;
  }

  // signature
  if (y < 150) {
    page = newPage();
    y = A4.h - M;
  }
  hline(page, M, M + W, y);
  y -= 14;
  text(page, "RECEIVED / HANDED OVER BY", M, y, { font: bold, size: 7.5, color: C.brand });
  y -= 14;
  text(page, i.eir.signed_by ?? "—", M, y, { font: bold, size: 11, color: C.ink });
  if (i.signature) {
    const sig = await embedImage(doc, i.signature);
    if (sig) drawFit(page, sig, M + W - 200, y + 10, 200, 70, "right");
  }

  pages.forEach((p, n) => {
    hline(p, M, A4.w - M, 34);
    text(p, "Photos, time and GPS recorded by the driver's phone in MatrixFleet. This record cannot be edited.", M, 26, { font: regular, size: 7, color: C.muted, maxWidth: W - 90 });
    rightText(p, `Page ${n + 1}/${pages.length}`, A4.w - M, 26, regular, 7, C.muted);
  });
  return doc.save();
}
