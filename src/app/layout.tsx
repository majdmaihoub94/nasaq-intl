import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans, IBM_Plex_Sans_Arabic } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { direction } from "@/lib/i18n";
import { getLocale } from "./locale";
import "./globals.css";

const plex = IBM_Plex_Sans({
  // The generated Arial fallback has Arabic letters and would win over Plex Arabic.
  adjustFontFallback: false, subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex" });
const plexArabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600"], variable: "--font-plex-arabic", preload: false });

export const metadata: Metadata = {
  title: { default: "Nasaq Sales Intelligence", template: "%s | Nasaq" },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };
// Every page depends on the session, and the security policy needs a fresh nonce.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={direction(locale)} className={`${plex.variable} ${plexArabic.variable}`}>
      <body>
        {children}
        <Toaster position={locale === "ar" ? "bottom-left" : "bottom-right"} dir={direction(locale)} />
      </body>
    </html>
  );
}
