"use server";
import { revalidatePath } from "next/cache";
import { requireOffice } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { actionError } from "@/lib/action-error";
import type { Job, JobPiece, PieceStatus, Role } from "@/lib/types";

const EDIT: Role[] = ["owner", "admin", "dispatcher"];
type Result = { ok: true } | { ok: false; error: string };

const pieceCode = (reference: string, seq: number) => `${reference}-${String(seq).padStart(2, "0")}`;

/** Make sure the job has `count` labelled pieces (adds new ones; never removes scanned ones). */
export async function setPieceCount(jobId: string, count: number): Promise<Result> {
  const ctx = await requireOffice(EDIT);
  if (!Number.isInteger(count) || count < 1 || count > 500) return { ok: false, error: "count" };
  const { data: job } = await ctx.supabase.from("hl_jobs").select("id,org_id,reference,status").eq("id", jobId).eq("org_id", ctx.org.id).maybeSingle<Pick<Job, "id" | "org_id" | "reference" | "status">>();
  if (!job) return { ok: false, error: "notFound" };
  if (["delivered", "invoiced", "cancelled"].includes(job.status)) return { ok: false, error: "closed" };

  const { data: existing } = await ctx.supabase.from("hl_job_pieces").select("id,seq,status,external").eq("job_id", job.id).order("seq").returns<Pick<JobPiece, "id" | "seq" | "status" | "external">[]>();
  const pieces = existing ?? [];
  const labelled = pieces.filter((p) => !p.external);
  if (labelled.length < count) {
    const maxSeq = pieces.reduce((m, p) => Math.max(m, p.seq), 0);
    const add = Array.from({ length: count - labelled.length }, (_, i) => maxSeq + i + 1);
    const { error } = await ctx.supabase
      .from("hl_job_pieces")
      .insert(add.map((seq) => ({ org_id: ctx.org.id, job_id: job.id, seq, code: pieceCode(job.reference, seq) })));
    if (error) return { ok: false, ...(await actionError(error, "pieces")) };
  } else if (labelled.length > count) {
    // remove the highest unscanned labelled pieces only
    const removable = labelled.filter((p) => p.status === "pending").sort((a, b) => b.seq - a.seq).slice(0, labelled.length - count);
    if (removable.length < labelled.length - count) return { ok: false, error: "scanned" };
    const { error } = await ctx.supabase.from("hl_job_pieces").delete().in("id", removable.map((p) => p.id));
    if (error) return { ok: false, ...(await actionError(error, "pieces")) };
  }
  await audit(ctx, "job.pieces_set", "job", job.id, { count });
  revalidatePath(`/app/jobs/${job.id}`);
  return { ok: true };
}

/** Office correction: mark a piece missing / damaged, or reset it. */
export async function setPieceStatus(pieceId: string, status: PieceStatus): Promise<Result> {
  const ctx = await requireOffice(EDIT);
  if (!["pending", "collected", "delivered", "missing", "damaged"].includes(status)) return { ok: false, error: "invalid" };
  const now = new Date().toISOString();
  const patch: Partial<JobPiece> = { status, scanned_by: ctx.user.id };
  if (status === "pending") Object.assign(patch, { collected_at: null, delivered_at: null });
  if (status === "collected") patch.collected_at = now;
  if (status === "delivered") patch.delivered_at = now;
  const { data, error } = await ctx.supabase.from("hl_job_pieces").update(patch).eq("id", pieceId).eq("org_id", ctx.org.id).select("job_id,code").maybeSingle<{ job_id: string; code: string }>();
  if (error) return { ok: false, ...(await actionError(error, "pieces")) };
  if (!data) return { ok: false, error: "notFound" };
  await audit(ctx, "job.piece_status", "job", data.job_id, { code: data.code, status });
  revalidatePath(`/app/jobs/${data.job_id}`);
  return { ok: true };
}
