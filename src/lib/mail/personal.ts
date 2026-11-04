// A mail to several people, each in their own date and time format and time zone (My account):
// the addresses are grouped by what their people chose, and one mail goes to each group. People
// who chose nothing, and addresses of nobody known, get the organisation's as one group.
import type { Prisma } from "@/generated/prisma/client";
import { isDateTimeFormat, isTimeZone } from "@/lib/date-format";
import { db } from "@/lib/db";
import { enqueueEmail, type OutgoingEmail } from "./outbox";

type Tx = Prisma.TransactionClient | typeof db;

/** What a mail's dates follow for its readers: their own format and zone, or null for the organisation's. */
export type MailPerson = { dateTimeFormat: string | null; timeZone: string | null };
export type MailGroup = { person: MailPerson | null; to: string[] };

/** The addresses grouped by their people's own format and zone; the organisation's group first (when any). */
export async function groupByPersonal(tx: Tx, addresses: (string | null | undefined)[]): Promise<MailGroup[]> {
  const to = [...new Set(addresses.filter((a): a is string => Boolean(a)).map((a) => a.trim().toLowerCase()).filter(Boolean))];
  if (!to.length) return [];
  const users = await tx.user.findMany({ where: { email: { in: to, mode: "insensitive" } }, select: { email: true, dateTimeFormat: true, timeZone: true } });
  const own = new Map<string, MailPerson>();
  for (const u of users) {
    const p = { dateTimeFormat: isDateTimeFormat(u.dateTimeFormat) ? u.dateTimeFormat : null, timeZone: isTimeZone(u.timeZone) ? u.timeZone : null };
    if (p.dateTimeFormat || p.timeZone) own.set(u.email.toLowerCase(), p);
  }
  const plain: MailGroup = { person: null, to: [] };
  const groups = new Map<string, MailGroup>();
  for (const a of to) {
    const p = own.get(a);
    if (!p) {
      plain.to.push(a);
      continue;
    }
    const key = `${p.dateTimeFormat ?? ""}|${p.timeZone ?? ""}`;
    const g = groups.get(key) ?? { person: p, to: [] };
    g.to.push(a);
    groups.set(key, g);
  }
  return [...(plain.to.length ? [plain] : []), ...groups.values()];
}

/**
 * Queues a mail to several people as one mail per format and zone among them, each rendered
 * for its readers. The copies (cc, bcc) and a given Message-ID ride with the first mail only.
 * Returns how many mails were queued.
 */
export async function enqueueEmailFor(
  email: Omit<OutgoingEmail, "subject" | "text" | "html">,
  render: (person: MailPerson | null) => Pick<OutgoingEmail, "subject" | "text" | "html">,
  tx: Tx = db,
) {
  const groups = await groupByPersonal(tx, email.to);
  let first = true;
  for (const g of groups) {
    await enqueueEmail({ ...email, ...(first ? {} : { cc: undefined, bcc: undefined, messageId: undefined }), to: g.to, ...render(g.person) }, tx);
    first = false;
  }
  return groups.length;
}
