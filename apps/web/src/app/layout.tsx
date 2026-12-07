import { Geist } from "next/font/google";
import { headers } from "next/headers";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { Telemetry } from "@/components/telemetry";
import { ThemeSync } from "@/components/theme/theme-sync";
import { THEME_SCRIPT } from "@/lib/theme";

import "./globals.css";

// Self-hosted by next/font at build time: browsers never contact Google (Next 16 font docs).
const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Campus MSOT",
    template: "%s · Campus MSOT",
  },
  description:
    "The Mirai School of Technology campus portal for students, campus presidents and Mirai HQ.",
  applicationName: "Campus MSOT",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    // suppressHydrationWarning: THEME_SCRIPT adds the `dark` class and color-scheme before React
    // hydrates, so <html> legitimately differs from the server render.
    <html lang="en" className={geistSans.variable} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <ThemeSync />
        <Telemetry
          dsn={process.env.SENTRY_DSN}
          release={process.env.SENTRY_RELEASE}
          environment={process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "development"}
        />
        {children}
      </body>
    </html>
  );
}
