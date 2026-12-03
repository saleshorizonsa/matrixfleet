import Link from "next/link";
import { LogOut, ShieldCheck } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth";
import { Logo } from "@/components/app/logo";
import { HqNav } from "./nav";

export const metadata = { title: { default: "Matrix HQ", template: "%s · Matrix HQ" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Matrix HQ — internal area for Matrix Infotech staff (platform admins). Everyone else gets a 404. */
export default async function HqLayout({ children }: { children: React.ReactNode }) {
  const me = await requirePlatformAdmin();
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-ink-950">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-ink-900 text-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-5">
          <Link href="/hq" className="flex items-center gap-2">
            <Logo dark size={26} />
            <span className="rounded-md bg-lime-signal px-1.5 py-0.5 text-[11px] font-bold uppercase text-ink-900">HQ</span>
          </Link>
          <HqNav />
          <div className="ml-auto flex items-center gap-3 text-sm text-white/70">
            <Link href="/app" className="rounded-lg px-2.5 py-1.5 hover:bg-white/10 hover:text-white">
              Open app
            </Link>
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <ShieldCheck className="h-4 w-4 text-lime-signal" /> {me.email}
            </span>
            <form action="/auth/signout" method="post">
              <button className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 hover:bg-white/10 hover:text-white" aria-label="Sign out">
                <LogOut className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-8">{children}</main>
    </div>
  );
}
