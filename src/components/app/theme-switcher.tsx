"use client";
import * as React from "react";
import { useTranslations } from "next-intl";
import { Monitor, Moon, Sun } from "lucide-react";
import { THEME_COOKIE, THEMES, themeClass, type ThemePref } from "@/lib/theme";
import { cn } from "@/lib/utils";

const ICON = { light: Sun, system: Monitor, dark: Moon } as const;

/** Apply the theme to <html> now and remember it (cookie read by the server on the next page load). */
function applyTheme(p: ThemePref) {
  const html = document.documentElement;
  html.classList.remove("dark", "theme-system");
  const cls = themeClass(p);
  if (cls) html.classList.add(cls);
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${THEME_COOKIE}=${p}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

/** Light / system / dark switch. Applies instantly and remembers the choice for a year. */
export function ThemeSwitcher({ initial, dark = false, className }: { initial: ThemePref; dark?: boolean; className?: string }) {
  const t = useTranslations("common.theme");
  const [pref, setPref] = React.useState<ThemePref>(initial);

  const choose = (p: ThemePref) => {
    setPref(p);
    applyTheme(p);
  };

  return (
    <div
      role="radiogroup"
      aria-label={t("label")}
      className={cn("inline-flex items-center gap-0.5 rounded-xl p-0.5", dark ? "bg-white/5 ring-1 ring-white/10" : "bg-slate-100 ring-1 ring-slate-200", className)}
    >
      {THEMES.map((p) => {
        const Icon = ICON[p];
        const active = pref === p;
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={active}
            title={t(p)}
            aria-label={t(p)}
            onClick={() => choose(p)}
            className={cn(
              "grid h-7 w-7 place-items-center rounded-lg transition",
              dark
                ? active
                  ? "bg-white/15 text-white"
                  : "text-white/45 hover:text-white"
                : active
                  ? "bg-card text-brand-600 shadow-sm"
                  : "text-slate-400 hover:text-slate-700",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
}
