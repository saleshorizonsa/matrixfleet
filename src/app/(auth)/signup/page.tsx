import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { MARKET_COOKIE, resolveMarket } from "@/lib/market";
import { SignupForm } from "./form";

export const metadata: Metadata = { title: "Start your free trial" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plan?: string; country?: string }> }) {
  const sp = await searchParams;
  // country chosen on the landing page (link, then saved choice), else the visitor's location
  const saved = sp.country ?? (await cookies()).get(MARKET_COOKIE)?.value;
  const country = resolveMarket(saved, (await headers()).get("x-vercel-ip-country"));
  return <SignupForm plan={sp.plan} country={country} />;
}
