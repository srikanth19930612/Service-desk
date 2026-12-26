// Phase 448: every mail about a request, from the first to the closing one, stays in one email thread.
// Mail programs keep mails together by two things: the same subject, and headers that name the mails
// before. So a mail goes out with the request's one subject, whatever it is about (its own heading and
// the bell say that), and names the mails its reader already has.
import type { Prisma } from "@/generated/prisma/client";
import type { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";

type Tx = Prisma.TransactionClient | typeof db;

/** A subject without the "Re:" and "Fwd:" in front of it. */
export const bareSubject = (s: string) => s.replace(/^\s*((re|fw|fwd|aw|sv)\s*:\s*)+/i, "").replace(/\s+/g, " ").trim();

/** A Message-ID another program can know: ours for a mail that came without one is not. */
export const realMessageId = (id: string | null | undefined) => (id && /^<[^<>\s]+>$/.test(id) && !id.endsWith("@inbound>") ? id : null);

/** Mails named in References besides the first ones: long lists are cut in the middle, as RFC 5322 allows. */
const LATEST = 8;

/** The headers for a mail whose reader has `had` (oldest first). Pure. */
export function threadHeaders(original: string | null, root: string, had: string[]) {
  const names = [...(original ? [original] : []), root, ...had.slice(0, 1), ...had.slice(1).slice(-LATEST)];
  return { inReplyTo: had.at(-1) ?? original ?? root, references: [...new Set(names)].join(" ") };
}

/**
 * The subject and headers of a mail about this request to these people, or null when it goes out as it
 * is. Someone who was part of the email that made the request gets the answers in that email's thread,
 * so with its own subject; anyone else in the desk's, which carries the request's number.
 */
export async function requestThread(tx: Tx, requestId: string, to: string[], root: string) {
  const settings = await getSetting("requests", tx);
  if (!settings.oneMailThread) return null;
  const r = await tx.request.findUnique({
    where: { id: requestId },
    select: { number: true, kind: true, subject: true, createdAt: true, mailSubject: true, mailMessageId: true, emailTo: true, emailCc: true, emailsToNotify: true, requester: { select: { email: true } } },
  });
  if (!r) return null;
  let original = realMessageId(r.mailMessageId);
  let subject = r.mailSubject;
  if (!subject) {
    // A request from before this phase: the email that made it was kept before the request was.
    const first = await tx.emailMessage.findFirst({
      where: { direction: "INBOUND", entityType: "Request", entityId: requestId, createdAt: { lte: r.createdAt } },
      orderBy: { createdAt: "asc" },
      select: { messageId: true, subject: true },
    });
    original = realMessageId(first?.messageId);
    subject = original && first ? first.subject : r.subject;
  }
  const people = new Set([r.requester.email, ...r.emailTo, ...r.emailCc, ...r.emailsToNotify].map((a) => a.toLowerCase()));
  const joins = original !== null && to.some((a) => people.has(a));
  const had = await tx.emailMessage.findMany({
    where: {
      entityType: "Request",
      entityId: requestId,
      messageId: { not: null },
      OR: [
        { direction: "OUTBOUND", status: { not: "FAILED" }, toAddresses: { hasSome: to } },
        { direction: "INBOUND", fromAddress: { in: to } },
      ],
    },
    orderBy: { createdAt: "asc" },
    select: { messageId: true },
  });
  const ids = had.flatMap((m) => realMessageId(m.messageId) ?? []);
  const bare = bareSubject(subject) || "(no subject)";
  return {
    subject: (joins ? `Re: ${bare}` : `[${formatRef(r, settings)}] ${bare}`).slice(0, 500),
    ...threadHeaders(joins ? original : null, root, ids),
  };
}
