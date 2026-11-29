import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/auth";
import { pdfResponse } from "@/lib/pdf/draw";
import { buildPieceLabelsPdf, type LabelFormat } from "@/lib/pdf/piece-labels";
import type { Job, JobPiece } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Barcode labels for a job's pieces (office staff).
 *   ?format=a4 (8 per sheet, default) | 4x6 (thermal)   ?skip=n (A4: skip used positions)   ?piece=<id> (reprint one)
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const ctx = await getContext();
  if (ctx.membership.role === "driver") return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const url = new URL(request.url);
  const format: LabelFormat = url.searchParams.get("format") === "4x6" ? "4x6" : "a4";
  const skip = Math.max(0, Math.min(7, Number(url.searchParams.get("skip")) || 0));
  const one = url.searchParams.get("piece");

  const { data: job } = await ctx.supabase.from("hl_jobs").select("*").eq("id", jobId).eq("org_id", ctx.org.id).maybeSingle<Job>();
  if (!job) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { data: rows } = await ctx.supabase.from("hl_job_pieces").select("id,seq,code,external").eq("job_id", job.id).order("seq").returns<Pick<JobPiece, "id" | "seq" | "code" | "external">[]>();
  const all = rows ?? [];
  if (!all.length) return NextResponse.json({ error: "no pieces" }, { status: 404 });
  const pieces = (one ? all.filter((p) => p.id === one) : all).map((p) => ({ seq: p.seq, code: p.code }));
  if (!pieces.length) return NextResponse.json({ error: "not found" }, { status: 404 });

  // "n of N" counts every piece of the job, also when one label is reprinted
  const bytes = await buildPieceLabelsPdf({ job, org: ctx.org, pieces, format, skip, total: all.length });
  return pdfResponse(bytes, `Labels-${job.reference}${one ? `-${pieces[0].seq}` : ""}.pdf`, true);
}
