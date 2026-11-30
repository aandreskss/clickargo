import type { Metadata } from "next";
import { Albert_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const albertSans = Albert_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-albert-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: { template: "%s · Clickargo", default: "Clickargo" },
  description: "Gestión de embarques para agentes de carga",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${albertSans.variable} ${ibmPlexMono.variable}`}>
      <body className="min-h-screen bg-[var(--color-surface-subtle)] text-[var(--color-text)] antialiased">
        {children}
      </body>
    </html>
  );
}
