import type { Metadata } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";
import { resolveLook } from "@/lib/appearance";
import { refreshDateTimeFormat } from "@/lib/instance";
import { customerLookOf } from "@/lib/customers/look";
import { getSetting } from "@/lib/settings";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import "./globals.css";
import { instanceSettings } from "@/lib/instance";
import { AppInstall } from "@/components/app-install";
import { appName, shortName } from "@/lib/app-install";
import { accessibilityAttributes, parseAccessibility } from "@/lib/accessibility";
import { ReadingMask } from "@/components/reading-mask";

// Plus Jakarta Sans for the interface and Geist Mono for record numbers and timers. Both faces are
// kept in the repository (SIL Open Font License, see fonts/), so a build never downloads anything
// and pages load no font from another site (the CSP allows fonts from self).
const jakarta = localFont({
  variable: "--font-jakarta",
  src: [{ path: "./fonts/plus-jakarta-sans-latin-wght-normal.woff2", weight: "200 800", style: "normal" }],
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "Arial", "sans-serif"],
});

const geistMono = localFont({
  variable: "--font-geist-mono",
  src: [{ path: "./fonts/geist-mono-latin-wght-normal.woff2", weight: "100 900", style: "normal" }],
  display: "swap",
  fallback: ["ui-monospace", "Consolas", "monospace"],
});

export async function generateMetadata(): Promise<Metadata> {
  const [instance, portal] = await Promise.all([instanceSettings(), getSetting("portal")]);
  // Phase 346: installed on an iPhone or iPad, the app is named and iconed like the manifest's.
  return {
    title: instance.name,
    description: instance.description || "IT service management",
    icons: { apple: [{ url: "/app-icon/180", sizes: "180x180", type: "image/png" }] },
    appleWebApp: { capable: true, title: shortName(appName(portal.title, instance.name)), statusBarStyle: "default" },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Render every page per request: the Content Security Policy nonce (src/proxy.ts) is only
  // added to scripts at request time, and a page built ahead of time would have none.
  await connection();
  // The signed-in person's appearance, or the organisation's.
  const user = await getCurrentUser();
  const [person, org, company] = await Promise.all([
    user ? db.user.findUnique({ where: { id: user.id }, select: { uiTheme: true, uiAccent: true, uiFontSize: true, accessibility: true } }) : null,
    getSetting("appearance"),
    // Phase 503: a customer's colour stands in for the organisation's, for its people.
    user?.userType === "REQUESTER" ? customerLookOf(user.id) : null,
    // Dates and times on every page follow the organisation's format (Instance settings).
    refreshDateTimeFormat(),
  ]);
  // Signed-out pages follow the organisation's look too.
  const look = resolveLook(person, company?.accent ? { ...org, accent: company.accent } : org);
  // Phase 359: the person's accessibility options, whatever the organisation says about appearance.
  // Each one switched on is an attribute here, so the page arrives already drawn that way.
  const access = parseAccessibility(person?.accessibility);
  return (
    <html
      lang="en"
      data-theme={look.theme}
      data-accent={look.accent}
      data-font={look.fontSize}
      {...accessibilityAttributes(access)}
      className={`${jakarta.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <AppInstall />
        {access.readingMask ? <ReadingMask /> : null}
      </body>
    </html>
  );
}
