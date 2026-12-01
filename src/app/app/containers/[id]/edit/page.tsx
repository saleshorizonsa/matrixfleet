import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { requireOffice } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { MoveForm } from "@/components/containers/move-form";
import type { ContainerMove, Location } from "@/lib/containers";

export const metadata = { title: "Edit container move" };

type Leg = {
  leg_seq: number; leg_kind: string; status: string; scheduled_date: string | null; price_net: number | null;
  pickup_name: string | null; delivery_name: string | null;
};

export default async function EditMovePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireOffice(["owner", "admin", "dispatcher"]);
  const t = await getTranslations("containers");
  const { data: move } = await ctx.supabase.from("hl_container_moves").select("*").eq("id", id).eq("org_id", ctx.org.id).maybeSingle<ContainerMove>();
  if (!move) notFound();
  const [{ data: customers }, { data: locations }, { data: legs }] = await Promise.all([
    ctx.supabase.from("hl_customers").select("id, name").eq("org_id", ctx.org.id).order("name").returns<{ id: string; name: string }[]>(),
    ctx.supabase.from("hl_locations").select("*").eq("org_id", ctx.org.id).order("name").returns<Location[]>(),
    ctx.supabase.from("hl_jobs").select("leg_seq, leg_kind, status, scheduled_date, price_net, pickup_name, delivery_name").eq("container_move_id", id).order("leg_seq").returns<Leg[]>(),
  ]);
  // re-select the saved places by name (legs store a copy of the address)
  const byName = (n: string | null | undefined) => (locations ?? []).find((l) => l.name === n)?.id ?? "customer";
  const first = legs?.[0];
  const second = legs?.[1];
  const places: Record<string, string> =
    move.direction === "import"
      ? { port_location_id: byName(first?.pickup_name), site_location_id: byName(first?.delivery_name), depot_location_id: byName(second?.delivery_name) }
      : move.direction === "export"
        ? { depot_location_id: byName(first?.pickup_name), site_location_id: byName(first?.delivery_name), port_location_id: byName(second?.delivery_name) }
        : { from_location_id: byName(first?.pickup_name), to_location_id: byName(first?.delivery_name) };

  return (
    <div>
      <Link href={`/app/containers/${id}`} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> {move.reference}
      </Link>
      <PageHeader title={t("editTitle", { ref: move.reference })} />
      <MoveForm
        customers={customers ?? []}
        locations={locations ?? []}
        currency={ctx.org.currency}
        initial={{
          move,
          places,
          legs: (legs ?? []).map((l) => ({ leg_seq: l.leg_seq, scheduled_date: l.scheduled_date, price_net: l.price_net, started: !["booked", "assigned", "quote"].includes(l.status) })),
        }}
      />
    </div>
  );
}
