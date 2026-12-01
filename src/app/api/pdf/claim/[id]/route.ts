import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/auth";
import { pdfResponse } from "@/lib/pdf/draw";
import { renderDocument } from "@/lib/documents";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Waiting-time claim pack PDF for a container move (office staff). ?download=1 → attachment. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getContext();
  if (ctx.membership.role === "driver") return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const doc = await renderDocument(ctx.supabase, ctx.org, "claim", id);
  if (!doc) return NextResponse.json({ error: "not found" }, { status: 404 });
  return pdfResponse(doc.bytes, doc.filename, new URL(request.url).searchParams.get("download") !== "1");
}
