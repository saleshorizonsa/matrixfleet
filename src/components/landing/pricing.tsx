"use client";
import * as React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Check, Sparkles } from "lucide-react";
import { PLANS } from "@/lib/plans";
import { buttonClass } from "@/components/ui";
import { intlLocale } from "@/lib/format";
import { priceLabel } from "@/lib/market";
import { CountrySelect, useCountryName, useMarket } from "./market";
import { cn } from "@/lib/utils";

export function PricingSection() {
  const t = useTranslations("landing.pricing");
  const tb = useTranslations("billing");
  const locale = intlLocale(useLocale());
  const tm = useTranslations("landing.market");
  const m = useMarket();
  const countryName = useCountryName()(m.code, m.name);
  const currency = m.priceCurrency;
  const vatNote =
    m.hasVat === false
      ? tm("noVat", { country: countryName })
      : m.region === "uk"
        ? tm("vatUk", { rate: m.vat })
        : tm("vatReverse", { rate: m.vat, country: countryName });

  return (
    <div>
      <div className="mb-10 flex flex-wrap items-center justify-center gap-3 text-sm text-slate-600">
        <span>{tm("pricesFor", { country: countryName, currency })}</span>
        <CountrySelect />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        {PLANS.map((plan) => (
          <div
            key={plan.id}
            className={cn(
              "relative flex flex-col rounded-3xl p-8 transition hover:-translate-y-1",
              plan.highlight ? "bg-ink-900 text-white shadow-2xl shadow-brand-500/25 ring-2 ring-brand-500" : "bg-card ring-1 ring-slate-200",
            )}
          >
            {plan.highlight && (
              <span className="absolute -top-3.5 left-8 inline-flex items-center gap-1 rounded-full bg-lime-signal px-3 py-1 text-xs font-bold text-ink-900">
                <Sparkles className="h-3 w-3" /> {tb("popular")}
              </span>
            )}
            <div className={cn("font-display text-xl font-semibold", plan.highlight ? "text-white" : "text-slate-900")}>{plan.name}</div>
            <p className={cn("mt-1 text-sm", plan.highlight ? "text-white/60" : "text-slate-500")}>{t(`desc.${plan.id}`)}</p>
            <div className="mt-6 flex items-baseline gap-1">
              <span className="font-display text-5xl font-bold">{priceLabel(m.priceOf(plan.id).price, currency, locale)}</span>
              <span className={cn("text-sm", plan.highlight ? "text-white/60" : "text-slate-500")}>{tb("perMonth")}</span>
            </div>
            <div className={cn("text-xs", plan.highlight ? "text-white/45" : "text-slate-400")}>{vatNote}</div>
            <Link
              href={`/signup?plan=${plan.id}&country=${m.code}`}
              className={buttonClass(plan.highlight ? "lime" : "dark", "lg", "mt-7 w-full")}
            >
              {t("cta")}
            </Link>
            <ul className="mt-8 space-y-3 text-sm">
              <li className="flex gap-3">
                <Check className={cn("h-5 w-5 shrink-0", plan.highlight ? "text-lime-signal" : "text-brand-500")} />
                {plan.extraVehiclePrice ? (
                  <span>
                    {tb("includesVehicles", { n: plan.includedVehicles })}
                    <span className={cn("block text-xs", plan.highlight ? "text-white/55" : "text-slate-500")}>
                      {tb("extraVehicle", { price: priceLabel(m.priceOf(plan.id).extra ?? 0, currency, locale) })}
                    </span>
                  </span>
                ) : (
                  tb("upToVehicles", { n: plan.includedVehicles })
                )}
              </li>
              <li className="flex gap-3">
                <Check className={cn("h-5 w-5 shrink-0", plan.highlight ? "text-lime-signal" : "text-brand-500")} />
                {Number.isFinite(plan.users) ? tb("upToUsers", { n: plan.users }) : tb("unlimitedUsers")}
              </li>
              {plan.features.map((f) => (
                <li key={f} className="flex gap-3">
                  <Check className={cn("h-5 w-5 shrink-0", plan.highlight ? "text-lime-signal" : "text-brand-500")} />
                  {tb(`features.${f}`)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-8 text-center text-sm text-slate-500">{t("trialNote")}</p>
    </div>
  );
}
