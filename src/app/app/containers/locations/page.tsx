import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { requireOffice } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { LocationsManager } from "@/components/containers/locations-manager";
import type { Location } from "@/lib/containers";

export const metadata = { title: "Ports & depots" };

export default async function LocationsPage() {
  const ctx = await requireOffice();
  const t = await getTranslations("containers");
  const { data } = await ctx.supabase.from("hl_locations").select("*").eq("org_id", ctx.org.id).order("kind").order("name").returns<Location[]>();
  return (
    <div>
      <Link href="/app/containers" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> {t("title")}
      </Link>
      <PageHeader title={t("locationsPage.title")} description={t("locationsPage.subtitle")} />
      <LocationsManager locations={data ?? []} defaultCountry={ctx.org.country} canEdit={["owner", "admin", "dispatcher"].includes(ctx.membership.role)} />
    </div>
  );
}
