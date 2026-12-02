import { COUNTRIES, country as findCountry, type CountryInfo } from "./countries";
import { priceCurrency, type Currency } from "./plans";

/**
 * The visitor's market on the public site: which country's prices, VAT and sample data to show.
 * Remembered in a first-party preference cookie and carried into sign-up.
 */
export const MARKET_COOKIE = "mf_country";
export const DEFAULT_MARKET = "GB";

/** Country from the saved choice, else the visitor's location (Vercel geo header), else the UK. */
export function resolveMarket(saved: string | null | undefined, geo: string | null | undefined): string {
  for (const c of [saved, geo]) {
    const hit = findCountry(c);
    if (hit) return hit.code;
  }
  return DEFAULT_MARKET;
}

export function marketInfo(code: string): CountryInfo & { priceCurrency: Currency } {
  const c = findCountry(code) ?? findCountry(DEFAULT_MARKET)!;
  return { ...c, priceCurrency: priceCurrency(c.currency) };
}

/** Price as shown on the site: no ".00" / ".000", but keep real fractions (e.g. BHD 3.5). */
export function priceLabel(amount: number, currency: string, locale: string) {
  return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount);
}

/** Flag emoji from an ISO country code (renders as letters where the OS has no flag glyphs). */
export function flag(code: string) {
  return String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));
}

/** Typical hourly cost of office/admin staff, in local currency — only the starting point of the savings calculator. */
const HOURLY: Record<string, number> = {
  GB: 18, IE: 22, DE: 22, FR: 20, ES: 15, IT: 17, NL: 22, BE: 22, PL: 40, PT: 10, AT: 22, SE: 200, DK: 230, FI: 20,
  CZ: 250, SK: 10, HU: 3000, RO: 35, BG: 7, GR: 10, HR: 9, SI: 13, LT: 10, LV: 9, EE: 11, LU: 26, CY: 12, MT: 12,
  NO: 260, CH: 35, SA: 45, AE: 50, BH: 5, OM: 4.5, QA: 50, KW: 4,
};

/** Slider settings for the hourly-cost input: default, min, max and a round step for this market. */
export function hourlyRange(code: string) {
  const def = HOURLY[code] ?? 18;
  const step = def >= 1000 ? 100 : def >= 100 ? 10 : def >= 10 ? 1 : 0.5;
  const round = (v: number) => Math.max(step, Math.round(v / step) * step);
  return { def, min: round(def * 0.5), max: round(def * 2.5), step };
}

export const MARKET_GROUPS = (["uk", "eu", "europe", "gcc"] as const).map((region) => ({
  region,
  countries: COUNTRIES.filter((c) => c.region === region).sort((a, b) => (region === "uk" ? 0 : a.name.localeCompare(b.name))),
}));
