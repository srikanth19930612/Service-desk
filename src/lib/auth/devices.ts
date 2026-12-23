// Phase 416: a sign-in from a browser the person has not used before is told to them: a bell
// notice for everyone, and a mail for technicians (requesters get no mail from this: the desk
// decides elsewhere what it mails its customers). The first browser an account is ever seen on is
// kept without a word, so nobody hears of this when it starts.
import { createHash } from "node:crypto";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { noticeFor } from "@/lib/notifications";
import { formatDateTimeFor } from "@/lib/time";

export type Device = { key: string; label: string };

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/Chrome\/|\bCriOS\//, "Chrome"],
  [/\bSafari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/\bWindows\b/, "Windows"],
  [/\bAndroid\b/, "Android"],
  [/\b(?:iPhone|iPad|iPod)\b/, "iPhone or iPad"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMac OS X\b|\bMacintosh\b/, "Mac"],
  [/\bLinux\b/, "Linux"],
];

/**
 * The browser and system a user agent names, without their versions: an update is no new device.
 * Nothing here proves who is signing in (anyone can send any user agent); it only tells a person
 * that a sign-in looked different from their earlier ones. Pure.
 */
export function deviceOf(userAgent: string | null | undefined): Device {
  const ua = (userAgent ?? "").slice(0, 500);
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1] ?? null;
  const system = SYSTEMS.find(([re]) => re.test(ua))?.[1] ?? null;
  const label = browser && system ? `${browser} on ${system}` : browser ? browser : system ? `A browser on ${system}` : "An unknown browser";
  return { key: createHash("sha256").update(label.toLowerCase()).digest("hex"), label };
}

export type DeviceOutcome = "first" | "known" | "new";

/**
 * Keeps the browser this sign-in came from. "new": the person has signed in before, but never from
 * this one, and has been told. Never throws: a sign-in must not fail over a notice.
 */
export async function noteSignInDevice(userId: string, userAgent: string | null | undefined, ip: string | null, now = new Date()): Promise<DeviceOutcome | null> {
  try {
    const device = deviceOf(userAgent);
    const known = await db.knownDevice.findUnique({ where: { userId_deviceKey: { userId, deviceKey: device.key } }, select: { id: true } });
    if (known) {
      await db.knownDevice.update({ where: { id: known.id }, data: { lastSeenAt: now } });
      return "known";
    }
    const earlier = await db.knownDevice.count({ where: { userId } });
    try {
      await db.knownDevice.create({ data: { userId, deviceKey: device.key, label: device.label, firstSeenAt: now, lastSeenAt: now, firstIp: ip } });
    } catch (err) {
      // Two sign-ins at once from the same new browser: the other one kept it, and tells of it.
      if ((err as { code?: string })?.code === "P2002") return "known";
      throw err;
    }
    if (!earlier) return "first";
    await tellOfNewDevice(userId, device, ip, now);
    return "new";
  } catch (err) {
    console.warn(`[auth] the sign-in's browser could not be kept: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function tellOfNewDevice(userId: string, device: Device, ip: string | null, now: Date) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, userType: true, isActive: true, timeZone: true, dateTimeFormat: true } });
  if (!user?.isActive) return;
  const from = ip ? ` from the address ${ip}` : "";
  await audit({ actorId: user.id, action: "login.new_device", entityType: "User", entityId: user.id, ipAddress: ip, changes: { device: device.label } });
  await noticeFor(db, user.id, {
    title: `New sign-in to your account: ${device.label}`,
    body: `Your account was signed in to${from}. If this was not you, change your password and tell your administrator.`,
    link: "/account",
    entityType: "User",
    entityId: user.id,
  });
  // Mail goes to technicians only. A requester is a customer: what they are mailed is decided elsewhere.
  if (user.userType !== "TECHNICIAN" || !user.email) return;
  const lines = [
    `Hello ${user.name},`,
    `Your Service Desk account was signed in to with ${device.label}${from}, on ${formatDateTimeFor(user, now)}. You had not signed in with that browser before.`,
    "If this was you, there is nothing to do.",
    "If it was not you, someone else has your password or your Microsoft account: change the password now and tell your administrator.",
  ];
  await enqueueEmail({
    to: [user.email],
    subject: "New sign-in to your Service Desk account",
    text: lines.join("\n\n"),
    html: renderEmailHtml("New sign-in to your account", lines, { label: "Open your account", url: `${appUrl()}/account` }),
    entityType: "User",
    entityId: user.id,
  });
}
