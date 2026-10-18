import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import { resolveLook } from "@/lib/appearance";
import { getSetting } from "@/lib/settings";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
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
  title: "SVNT Service Desk",
  description: "IT service management for SVNT",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Render every page per request: the Content Security Policy nonce (src/proxy.ts) is only
  // added to scripts at request time, and a page built ahead of time would have none.
  await connection();
  // The signed-in person's appearance, or the organisation's.
  const user = await getCurrentUser();
  const [person, org] = await Promise.all([
    user ? db.user.findUnique({ where: { id: user.id }, select: { uiTheme: true, uiAccent: true, uiFontSize: true } }) : null,
    getSetting("appearance"),
  ]);
  // Signed-out pages follow the organisation's look too.
  const look = resolveLook(person, org);
  return (
    <html
      lang="en"
      data-theme={look.theme}
      data-accent={look.accent}
      data-font={look.fontSize}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
