import "server-only";
import bwipjs from "bwip-js/node";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { embedFonts } from "./fonts";
import { drawQr, arText, hasArabic } from "./gcc";
import { country } from "@/lib/countries";
import type { Job, Organization } from "@/lib/types";

export type LabelFormat = "4x6" | "a4";

export interface LabelPiece {
  seq: number;
  code: string;
}

const MM = 72 / 25.4;
const INK = rgb(0, 0, 0);
const MUTED = rgb(0.35, 0.38, 0.42);

/** Code 128 barcode (bwip-js renders it as stroked lines; we draw each bar as a filled rectangle). */
function drawCode128(page: PDFPage, text: string, x: number, yTop: number, width: number, height: number) {
  const svg = bwipjs.toSVG({ bcid: "code128", text, scale: 1, height: 10, includetext: false, paddingwidth: 0, paddingheight: 0 });
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!vb) return;
  const sx = width / Number(vb[1]);
  for (const m of svg.matchAll(/<path stroke="#000000" stroke-width="([\d.]+)" d="([^"]+)"/g)) {
    const w = Number(m[1]);
    for (const bar of m[2].matchAll(/M([\d.]+) [\d.]+L[\d.]+ [\d.]+/g)) {
      const cx = Number(bar[1]);
      page.drawRectangle({ x: x + (cx - w / 2) * sx, y: yTop - height, width: w * sx, height, color: INK });
    }
  }
}

function fit(font: PDFFont, s: string, size: number, maxW: number) {
  let t = hasArabic(s) ? arText(s) : s;
  if (font.widthOfTextAtSize(t, size) <= maxW) return t;
  while (t.length > 1 && font.widthOfTextAtSize(t + "…", size) > maxW) t = t.slice(0, -1);
  return t + "…";
}

interface Ctx {
  regular: PDFFont;
  bold: PDFFont;
  job: Job;
  org: Pick<Organization, "name" | "legal_name">;
  total: number;
}

/** One shipping label. (x, yTop) = top-left corner, w × h in points. */
function drawLabel(page: PDFPage, c: Ctx, piece: LabelPiece, x: number, yTop: number, w: number, h: number) {
  const pad = Math.max(8, w * 0.035);
  // 1 = A4 sheet label; tall thermal labels (4x6) get larger text and codes
  const s = Math.min(w / (h > w ? 200 : 280), h / 192);
  const L = x + pad;
  const R = x + w - pad;
  const innerW = R - L;
  const text = (v: string, px: number, py: number, size: number, font = c.regular, color = INK, maxW = innerW) =>
    page.drawText(fit(font, v, size, maxW), { x: px, y: py - size, size, font, color });

  page.drawRectangle({ x: x + 2, y: yTop - h + 2, width: w - 4, height: h - 4, borderColor: rgb(0.85, 0.86, 0.88), borderWidth: 0.5 });

  // header: company · job reference
  let y = yTop - pad;
  text(c.org.legal_name || c.org.name, L, y, 7.5 * s, c.bold, MUTED, innerW * 0.6);
  const ref = c.job.reference;
  page.drawText(ref, { x: R - c.bold.widthOfTextAtSize(ref, 9 * s), y: y - 9 * s, size: 9 * s, font: c.bold, color: INK });
  y -= 13 * s;
  page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 0.8, color: INK });
  y -= 5 * s;

  // piece n of N (big) + handling flags
  const pieceTxt = `${piece.seq} / ${c.total}`;
  text("PIECE", L, y, 6.5 * s, c.bold, MUTED);
  text(pieceTxt, L, y - 8 * s, 22 * s, c.bold);
  const flags = [c.job.adr ? `ADR${c.job.adr_un_number ? ` UN${c.job.adr_un_number}` : ""}` : "", c.job.temperature_controlled ? "CHILLED" : ""].filter(Boolean);
  let fx = R;
  for (const f of flags.reverse()) {
    const fw = c.bold.widthOfTextAtSize(f, 8 * s) + 8 * s;
    fx -= fw;
    page.drawRectangle({ x: fx, y: y - 16 * s, width: fw, height: 13 * s, color: INK });
    page.drawText(f, { x: fx + 4 * s, y: y - 13 * s, size: 8 * s, font: c.bold, color: rgb(1, 1, 1) });
    fx -= 4 * s;
  }
  y -= 38 * s;

  // deliver to
  const ctry = country(c.job.delivery_country)?.name ?? c.job.delivery_country ?? "";
  text("DELIVER TO", L, y, 6.5 * s, c.bold, MUTED);
  y -= 8 * s;
  if (c.job.delivery_name) {
    text(c.job.delivery_name, L, y, 10 * s, c.bold);
    y -= 12 * s;
  }
  if (c.job.delivery_address) {
    text(c.job.delivery_address, L, y, 8.5 * s);
    y -= 10.5 * s;
  }
  text([c.job.delivery_postcode, c.job.delivery_city].filter(Boolean).join(" ") + (ctry ? `, ${ctry}` : ""), L, y, 10 * s, c.bold);
  y -= 13 * s;
  const from = [c.job.pickup_city, c.job.pickup_country].filter(Boolean).join(", ");
  if (from) {
    text(`From: ${from}`, L, y, 7.5 * s, c.regular, MUTED);
    y -= 10 * s;
  }

  // codes: QR (phones) + Code 128 (handheld scanners) + human-readable code
  const bottom = yTop - h + pad;
  const qrSize = Math.max(48, Math.min(y - bottom - 4 * s, innerW * (h > w ? 0.42 : 0.36)));
  drawQr(page, piece.code, L - 4 * s, bottom + qrSize, qrSize);
  const bx = L + qrSize + 6 * s;
  const bw = R - bx;
  const bh = Math.min(qrSize * 0.55, 46 * s);
  drawCode128(page, piece.code, bx, bottom + qrSize - 6 * s, bw, bh);
  const codeSize = Math.min(11 * s, (bw / Math.max(piece.code.length, 1)) * 1.6);
  page.drawText(piece.code, { x: bx + (bw - c.bold.widthOfTextAtSize(piece.code, codeSize)) / 2, y: bottom + qrSize - 6 * s - bh - codeSize - 3 * s, size: codeSize, font: c.bold, color: INK });
}

/**
 * Labels for a job's pieces. "4x6": one 4×6 inch thermal label per page. "a4": 8 per A4 sheet
 * (2 × 4, 99.1 × 67.7 mm — Avery L7165 and equivalents); `skip` leaves used positions on a sheet empty.
 */
export async function buildPieceLabelsPdf(opts: {
  job: Job;
  org: Pick<Organization, "name" | "legal_name">;
  pieces: LabelPiece[];
  format: LabelFormat;
  skip?: number;
  /** total pieces on the job (for "n of N" when reprinting one label) */
  total?: number;
}) {
  const doc = await PDFDocument.create();
  const { regular, bold } = await embedFonts(doc);
  doc.setTitle(`Labels ${opts.job.reference}`);
  doc.setCreator("MatrixFleet · Matrix Infotech Ltd");
  const ctx: Ctx = { regular, bold, job: opts.job, org: opts.org, total: opts.total ?? opts.pieces.length };

  if (opts.format === "4x6") {
    const W = 4 * 72;
    const H = 6 * 72;
    for (const p of opts.pieces) {
      const page = doc.addPage([W, H]);
      drawLabel(page, ctx, p, 0, H, W, H);
    }
  } else {
    const A4 = { w: 595.28, h: 841.89 };
    const lw = 99.1 * MM;
    const lh = 67.7 * MM;
    const left = (A4.w - 2 * lw - 2.5 * MM) / 2;
    const top = (A4.h - 4 * lh) / 2;
    let slot = Math.max(0, Math.min(7, opts.skip ?? 0));
    let page: PDFPage | null = null;
    for (const p of opts.pieces) {
      if (!page || slot === 0) page = doc.addPage([A4.w, A4.h]);
      const col = slot % 2;
      const row = Math.floor(slot / 2);
      drawLabel(page, ctx, p, left + col * (lw + 2.5 * MM), A4.h - top - row * lh, lw, lh);
      slot = (slot + 1) % 8;
    }
  }
  return doc.save();
}
