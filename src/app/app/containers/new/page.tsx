import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { requireOffice } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { MoveForm } from "@/components/containers/move-form";
import type { Location } from "@/lib/containers";

export const metadata = { title: "New container move" };

export default async function NewMovePage() {
  const ctx = await requireOffice(["owner", "admin", "dispatcher"]);
  const t = await getTranslations("containers");
  const [{ data: customers }, { data: locations }] = await Promise.all([
    ctx.supabase.from("hl_customers").select("id, name").eq("org_id", ctx.org.id).order("name").returns<{ id: string; name: string }[]>(),
    ctx.supabase.from("hl_locations").select("*").eq("org_id", ctx.org.id).order("name").returns<Location[]>(),
  ]);
  return (
    <div>
      <Link href="/app/containers" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> {t("title")}
      </Link>
      <PageHeader title={t("newTitle")} description={t("newSubtitle")} />
      <MoveForm customers={customers ?? []} locations={locations ?? []} currency={ctx.org.currency} />
    </div>
  );
}
