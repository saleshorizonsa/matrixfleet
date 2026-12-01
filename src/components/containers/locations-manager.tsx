"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Anchor, Building2, Loader2, MapPin, Plus, Sparkles, Trash2, Warehouse } from "lucide-react";
import { addPresetPorts, deleteLocation, saveLocation } from "@/app/app/containers/actions";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, Select, EmptyState } from "@/components/ui";
import { SubmitButton } from "@/components/app/client";
import { COUNTRIES } from "@/lib/countries";
import { LOCATION_KINDS, type Location } from "@/lib/containers";

const ICON = { port: Anchor, terminal: Anchor, depot: Warehouse, warehouse: Warehouse, customer_site: Building2, other: MapPin } as const;

export function LocationsManager({ locations, defaultCountry, canEdit }: { locations: Location[]; defaultCountry: string; canEdit: boolean }) {
  const t = useTranslations("containers.locationsPage");
  const tk = useTranslations("containers.kind");
  const router = useRouter();
  const formRef = React.useRef<HTMLFormElement>(null);
  const [pending, start] = React.useTransition();
  const [state, action] = React.useActionState(async (prev: { error?: string } | undefined, fd: FormData) => {
    const r = await saveLocation(prev, fd);
    if (!r?.error) {
      toast.success(t("saved"));
      formRef.current?.reset();
      router.refresh();
    }
    return r;
  }, undefined);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
      <Card className="overflow-hidden">
        <CardHeader
          title={t("listTitle", { n: locations.length })}
          action={
            canEdit && (
              <Button
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const n = await addPresetPorts();
                    toast.success(t("presetsAdded", { n }));
                    router.refresh();
                  })
                }
              >
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {t("addPresets")}
              </Button>
            )
          }
        />
        {locations.length === 0 ? (
          <EmptyState icon={<Anchor className="h-6 w-6" />} title={t("emptyTitle")} description={t("emptyText")} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {locations.map((l) => {
              const Icon = ICON[l.kind] ?? MapPin;
              return (
                <li key={l.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900">{l.name}</div>
                    <div className="truncate text-xs text-slate-500">
                      {[l.address, l.city, l.country].filter(Boolean).join(", ")}
                      {l.opening_hours ? ` · ${l.opening_hours}` : ""}
                    </div>
                  </div>
                  <Badge tone={l.kind === "port" || l.kind === "terminal" ? "brand" : l.kind === "depot" ? "slate" : "teal"}>{tk(l.kind)}</Badge>
                  {canEdit && (
                    <button
                      type="button"
                      title={t("delete")}
                      aria-label={t("delete")}
                      onClick={() => {
                        if (window.confirm(t("deleteConfirm", { name: l.name }))) start(async () => {
                          await deleteLocation(l.id);
                          router.refresh();
                        });
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {canEdit && (
        <Card>
          <CardHeader title={t("addTitle")} description={t("addHint")} />
          <CardBody>
            <form ref={formRef} action={action} className="grid gap-3">
              <Field label={t("name")}>
                <Input name="name" required maxLength={160} placeholder="Jeddah Islamic Port — South Terminal" />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label={t("kindLabel")}>
                  <Select name="kind" defaultValue="depot">
                    {LOCATION_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {tk(k)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("country")}>
                  <Select name="country" defaultValue={defaultCountry}>
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label={t("address")}>
                <Input name="address" />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label={t("city")}>
                  <Input name="city" />
                </Field>
                <Field label={t("postcode")}>
                  <Input name="postcode" />
                </Field>
              </div>
              <Field label={t("hours")} hint={t("hoursHint")}>
                <Input name="opening_hours" placeholder="Sun–Thu 07:00–22:00" />
              </Field>
              {state?.error && <p className="text-sm text-rose-600">{t("error")}</p>}
              <SubmitButton>
                <Plus className="h-4 w-4" /> {t("add")}
              </SubmitButton>
            </form>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
