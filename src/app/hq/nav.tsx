"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/hq", label: "Overview" },
  { href: "/hq/customers", label: "Customers" },
  { href: "/hq/pricing", label: "Pricing" },
];

export function HqNav() {
  const path = usePathname();
  return (
    <nav className="flex items-center gap-1 text-sm">
      {ITEMS.map((i) => {
        const active = i.href === "/hq" ? path === "/hq" : path.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            className={cn("rounded-lg px-3 py-1.5 font-medium transition", active ? "bg-white/10 text-white" : "text-white/60 hover:text-white")}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
