import type { Metadata } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { connection } from "next/server";
import { resolveLook } from "@/lib/appearance";
import { refreshDateTimeFormat } from "@/lib/instance";
import { getSetting } from "@/lib/settings";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import "./globals.css";
import { instanceSettings } from "@/lib/instance";

// Plus Jakarta Sans for the interface and Geist Mono for record numbers and timers. next/font
// bundles the files with the app, so pages load no font from another site (the CSP allows fonts
// from self).
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  weight: ["400", "500", "600", "700", "800"],
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const instance = await instanceSettings();
  return { title: instance.name, description: instance.description || "IT service management" };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Render every page per request: the Content Security Policy nonce (src/proxy.ts) is only
  // added to scripts at request time, and a page built ahead of time would have none.
  await connection();
  // The signed-in person's appearance, or the organisation's.
  const user = await getCurrentUser();
  const [person, org] = await Promise.all([
    user ? db.user.findUnique({ where: { id: user.id }, select: { uiTheme: true, uiAccent: true, uiFontSize: true } }) : null,
    getSetting("appearance"),
    // Dates and times on every page follow the organisation's format (Instance settings).
    refreshDateTimeFormat(),
  ]);
  // Signed-out pages follow the organisation's look too.
  const look = resolveLook(person, org);
  return (
    <html
      lang="en"
      data-theme={look.theme}
      data-accent={look.accent}
      data-font={look.fontSize}
      className={`${jakarta.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
