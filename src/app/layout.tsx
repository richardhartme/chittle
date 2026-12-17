import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";

import { BrandMark } from "@/components/illustrations";
import { SiteNav } from "@/components/site-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { THEME_SCRIPT } from "@/lib/theme";

import "./globals.css";

const grotesk = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-grotesk" });

export const metadata: Metadata = {
  title: "Chittle — Interview practice and story rehearsal",
  description:
    "Prepare Target Roles and a STAR Story Bank, record answers to interview questions on camera or with audio only, and get role-calibrated feedback out of 1000.",
};

// Every page here depends on the signed-in user, so the shell (header and
// frame) is static and the page content streams in behind the boundary.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme script sets data-theme on <html> before React hydrates, so React keeps it.
    <html lang="en" className={grotesk.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <header className="site-header">
          <Link href="/" className="brand">
            <BrandMark />
            Chittle
          </Link>
          <div className="site-header-end">
            <Suspense fallback={null}>
              <SiteNav />
            </Suspense>
            <ThemeToggle />
          </div>
        </header>
        <main className="container">
          <Suspense fallback={<p className="muted">Loading…</p>}>{children}</Suspense>
        </main>
        <footer className="site-footer">
          <a href="https://github.com/richardhartme/chittle" target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
        </footer>
      </body>
    </html>
  );
}
