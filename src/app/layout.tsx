import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { THEME_COOKIE, parseTheme, themeClass } from "@/lib/theme";
import { Toaster } from "sonner";
import "./globals.css";

const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-inter" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-jakarta" });

export const metadata: Metadata = {
  title: {
    default: "MatrixFleet — Transport management for UK, EU & GCC hauliers",
    template: "%s · MatrixFleet",
  },
  description:
    "Jobs, dispatch, live tracking, driver app, proof of delivery, VAT-ready invoicing and compliance for small and medium haulage and delivery companies. Powered by Matrix Infotech Ltd.",
  applicationName: "MatrixFleet",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "MatrixFleet", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon.svg", apple: "/icons/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0a1128" },
    { media: "(prefers-color-scheme: dark)", color: "#040816" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang={locale} className={`${inter.variable} ${jakarta.variable} ${themeClass(theme)}`} suppressHydrationWarning>
      <body>
        <NextIntlClientProvider>
          {children}
          <Toaster richColors position="top-right" closeButton theme={theme} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
