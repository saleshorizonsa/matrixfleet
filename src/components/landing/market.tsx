"use client";
import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import { MARKET_COOKIE, MARKET_GROUPS, flag, marketInfo } from "@/lib/market";
import { intlLocale } from "@/lib/format";
import { cn } from "@/lib/utils";

type Ctx = { country: string; setCountry: (code: string) => void };
const MarketContext = React.createContext<Ctx>({ country: "GB", setCountry: () => {} });

/** Holds the visitor's chosen country for the landing page; the server passes the detected/saved one. */
export function MarketProvider({ initial, children }: { initial: string; children: React.ReactNode }) {
  const [country, setState] = React.useState(initial);
  const setCountry = React.useCallback((code: string) => {
    setState(code);
    // preference cookie (1 year): read by the landing page and pre-fills the sign-up country
    document.cookie = `${MARKET_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  }, []);
  const value = React.useMemo(() => ({ country, setCountry }), [country, setCountry]);
  return <MarketContext.Provider value={value}>{children}</MarketContext.Provider>;
}

export function useMarket() {
  const { country, setCountry } = React.useContext(MarketContext);
  return { ...marketInfo(country), setCountry };
}

/** Localised country name (falls back to the English name). */
export function useCountryName() {
  const locale = intlLocale(useLocale());
  const names = React.useMemo(() => {
    try {
      return new Intl.DisplayNames([locale], { type: "region" });
    } catch {
      return null;
    }
  }, [locale]);
  return (code: string, fallback: string) => names?.of(code) ?? fallback;
}

/** Compact country picker (flag + currency) for the landing top bar. Native select: keyboard and screen-reader friendly. */
export function CountrySelect({ className, dark }: { className?: string; dark?: boolean }) {
  const t = useTranslations("landing.market");
  const m = useMarket();
  const name = useCountryName();
  return (
    <label
      className={cn(
        "relative inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium ring-1 transition",
        dark ? "text-white/80 ring-white/15 hover:bg-white/5 hover:text-white" : "text-slate-700 ring-slate-200 hover:bg-slate-50",
        className,
      )}
      title={t("label")}
    >
      <span aria-hidden>{flag(m.code)}</span>
      <span>{m.priceCurrency}</span>
      <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden />
      <select
        aria-label={t("label")}
        value={m.code}
        onChange={(e) => m.setCountry(e.target.value)}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      >
        {MARKET_GROUPS.map((g) => (
          <optgroup key={g.region} label={t(`regions.${g.region}`)}>
            {g.countries.map((c) => (
              <option key={c.code} value={c.code} className="text-slate-900">
                {name(c.code, c.name)} · {marketInfo(c.code).priceCurrency}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
