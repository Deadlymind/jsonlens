import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, Martian_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Providers } from "@/components/site/providers";
import { DesignArrives } from "@/design/arrive";
import { Arrive } from "@/kit/Arrive";
import { site } from "@/lib/site";
import { LanguageRuntime } from "./language";
import "@/styles/base.css";

const mono = Martian_Mono({ variable: "--font-martian", subsets: ["latin"], axes: ["wdth"], display: "swap" });
const sans = Hanken_Grotesk({ variable: "--font-hanken", subsets: ["latin"], display: "swap" });

const card = { url: "/social/en.png", width: 1200, height: 630, alt: "A JSON document drawn as a map of coloured blocks, with a round lens over one of them" };

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: site.title, template: `%s | ${site.name}` },
  description: site.description,
  keywords: site.keywords,
  applicationName: site.name,
  alternates: { canonical: "/" },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml", sizes: "any" }], apple: "/icons/apple.png" },
  openGraph: { type: "website", siteName: site.name, title: site.title, description: site.description, url: "/", images: [card] },
  twitter: { card: "summary_large_image", title: site.title, description: site.description, images: [card.url] },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef2fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1930" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${mono.variable} ${sans.variable}`}>
      <head>
        <DesignArrives here="new" />
      </head>
      <body>
        <Arrive />
        <Providers>{children}</Providers>
        <LanguageRuntime />
      </body>
    </html>
  );
}
