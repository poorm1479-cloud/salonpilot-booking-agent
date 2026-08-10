import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";

import { ThemeSync } from "@/components/theme/ThemeSync";
import {
  DEFAULT_COLOR_MODE,
  DEFAULT_THEME,
  THEME_BOOTSTRAP_SCRIPT,
} from "@/lib/theme";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SalonPilot — Built for Solo Stylists",
  description:
    "Everything your chair needs. Simple and affordable booking for solo stylists — $19/month.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme={DEFAULT_THEME}
      data-color-mode={DEFAULT_COLOR_MODE}
      data-scheme="dark"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <Script
          id="salonpilot-theme-bootstrap"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }}
        />
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
