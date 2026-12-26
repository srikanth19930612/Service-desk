// Phase 449: mails that did not arrive. A returned mail is matched to the mail it is about, which then
// says who did not get it and why; its request shows it, and the request's technician hears of it.
// Whether an address is wrong is read from those mails, so correcting the address, or a mail from it,
// ends the warning by itself. Server only.
import { db } from "@/lib/db";
import { BOUNCE_TEXT, bouncesOf, type BounceReport, type MailBounce } from "./bounce";
import { logSystem } from "@/lib/system-log";

export const UNDELIVERED_EVENT = "request.mail_undelivered.technician";

type Failure = Omit<MailBounce, "at">;

/**
 * Notes on a sent mail that these addresses did not get it, once per address, and tells the request's
 * technician. Returns the addresses that are news.
 */
export async function noteUndelivered(mailId: string, failures: Failure[], now = new Date()): Promise<Failure[]> {
  const news = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "EmailMessage" WHERE id = ${mailId} FOR UPDATE`;
    const mail = await tx.emailMessage.findUnique({ where: { id: mailId }, select: { bounces: true } });
    if (!mail) return [];
    const kept = bouncesOf(mail.bounces);
    const fresh = failures.filter((f) => !kept.some((b) => b.address === f.address));
    if (fresh.length) await tx.emailMessage.update({ where: { id: mailId }, data: { bounces: [...kept, ...fresh.map((f) => ({ ...f, at: now.toISOString() }))], bouncedAt: now } });
    return fresh;
  });
  if (!news.length) return news;
  const mail = await db.emailMessage.findUniqueOrThrow({ where: { id: mailId }, select: { subject: true, entityType: true, entityId: true, notificationEvent: true } });
  await logSystem({
    message: `Mail "${mail.subject.slice(0, 120)}" did not reach ${news.map((n) => n.address).join(", ").slice(0, 200)}.`,
    module: "Mail",
    subModule: "Outgoing",
    action: "Deliver",
    type: "ERROR",
    probableCause: news.map((n) => `${BOUNCE_TEXT[n.kind]}${n.code ? ` (${n.code})` : ""}`).join(" "),
  });
  // Never about the notice itself, which would go round and round.
  if (mail.entityType === "Request" && mail.entityId && mail.notificationEvent !== UNDELIVERED_EVENT) {
    // Loaded here: the notices are sent through this folder's outbox.
    const { tellUndelivered } = await import("@/lib/requests/undelivered-notice");
    await tellUndelivered(mail.entityId, news);
  }
  return news;
}

/**
 * Matches a returned mail to the mail it is about: one of ours whose Message-ID it names, sent to the
 * address it names. Anything else is not believed, as anyone can write such a report. Returns what the
 * mailbox says of it, or null when it is about no mail of ours.
 */
export async function takeBounce(report: BounceReport): Promise<string | null> {
  if (!report.ids.length) return null;
  const mails = await db.emailMessage.findMany({
    where: { direction: "OUTBOUND", messageId: { in: report.ids } },
    orderBy: { createdAt: "desc" },
    select: { id: true, toAddresses: true, ccAddresses: true, bccAddresses: true },
  });
  const said: string[] = [];
  for (const f of report.failures) {
    const mail = mails.find((m) => [...m.toAddresses, ...m.ccAddresses, ...m.bccAddresses].some((a) => a.toLowerCase() === f.address));
    if (!mail) continue;
    await noteUndelivered(mail.id, [f]);
    said.push(`${f.address}: ${BOUNCE_TEXT[f.kind]}`);
  }
  return said.length ? `Returned mail. ${said.join(" ")}` : null;
}

/** Whether it says something of the address: not when one mail was too large, or our own server was down. */
const aboutAddress = (b: MailBounce) => b.kind !== "SIZE" && (b.kind !== "OTHER" || b.code !== null);

/** A mail that has not come back a day after it was sent has arrived. */
const SETTLED_MS = 24 * 3_600_000;

/**
 * Which of these addresses mail does not reach just now, and why: the last mail to it that is known to
 * have arrived or not came back, and nobody has written from it since.
 */
export async function undeliverable(addresses: string[], now = new Date()): Promise<Map<string, MailBounce>> {
  const asked = [...new Set(addresses.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  const out = new Map<string, MailBounce>();
  if (!asked.length) return out;
  const any = { OR: [{ toAddresses: { hasSome: asked } }, { ccAddresses: { hasSome: asked } }, { bccAddresses: { hasSome: asked } }] };
  const returned = await db.emailMessage.findMany({ where: { bouncedAt: { not: null }, ...any }, orderBy: { createdAt: "asc" }, select: { createdAt: true, bounces: true } });
  const last = new Map<string, { sent: Date; bounce: MailBounce }>();
  for (const m of returned) for (const b of bouncesOf(m.bounces)) if (asked.includes(b.address) && aboutAddress(b)) last.set(b.address, { sent: m.createdAt, bounce: b });
  for (const [address, { sent, bounce }] of last) {
    const later = await db.emailMessage.findFirst({
      where: {
        createdAt: { gt: sent },
        OR: [
          { direction: "INBOUND", fromAddress: address, status: { not: "IGNORED" } },
          { direction: "OUTBOUND", status: "SENT", sentAt: { lt: new Date(now.getTime() - SETTLED_MS) }, bouncedAt: null, OR: [{ toAddresses: { has: address } }, { ccAddresses: { has: address } }] },
        ],
      },
      select: { id: true },
    });
    if (!later) out.set(address, bounce);
  }
  return out;
}
