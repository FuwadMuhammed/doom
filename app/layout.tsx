import type { Metadata } from "next";
import { Anton, Inter_Tight, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const display = Anton({ subsets: ["latin"], weight: "400", variable: "--font-display" });
const sans = Inter_Tight({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

const title = "Iron Man / Doom — Liquid Reveal";
const description =
  "Move your cursor to melt the armor and reveal Doom underneath. A liquid mask reveal fan study by fuwad.design, built with Next.js, React Three Fiber, GLSL and GSAP.";

export const metadata: Metadata = {
  // absolute base for share-image URLs (override with NEXT_PUBLIC_SITE_URL)
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://doom.byfu.app"),
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "fuwad.design" },
  twitter: { card: "summary_large_image", title, description },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
