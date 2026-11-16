// A record's Conversations tab (problems from Phase 197, changes and releases from Phase 200): its
// notes, the emails sent from it with "Send notification", replies to them where the record takes
// replies, and its system notifications (assignment, approvals, status and other automatic mails),
// oldest first. Emails sent one per person at once read as one entry with all recipients.
import { db } from "@/lib/db";
import { stripQuotedReply } from "@/lib/requests/email-utils";
import { ownerWhere, type Owner } from "@/lib/work/items";

export type ConversationFilter = { emails: boolean; system: boolean; notes: boolean };
export type ConversationEntry =
  | { kind: "note"; id: string; at: Date; author: string | null; authorId: string | null; body: string }
  | { kind: "email" | "system"; id: string; at: Date; subject: string; body: string; to: string[] }
  | { kind: "response"; id: string; at: Date; subject: string; body: string; from: string };

/** Where a record's conversation lives: its notes' owner and the email types sent from it. */
export type ConversationSource = {
  owner: Owner;
  /** Emails sent by hand ("Send notification"). */
  notification: string;
  /** The record's automatic emails. */
  system: string;
  /** Replies to its emails, for records that take them (problems). */
  response?: string;
};

export async function recordConversations(src: ConversationSource, filter: ConversationFilter): Promise<ConversationEntry[]> {
  const id = src.owner.id;
  const types = [...(filter.emails ? [src.notification] : []), ...(filter.system ? [src.system] : [])];
  const [notes, mails, responses] = await Promise.all([
    filter.notes ? db.workNote.findMany({ where: ownerWhere(src.owner), orderBy: { createdAt: "asc" }, take: 500, include: { author: { select: { name: true } } } }) : [],
    types.length
      ? db.emailMessage.findMany({
          where: { direction: "OUTBOUND", entityType: { in: types }, entityId: id },
          orderBy: { createdAt: "asc" },
          take: 500,
          select: { id: true, entityType: true, subject: true, textBody: true, toAddresses: true, ccAddresses: true, createdAt: true },
        })
      : [],
    filter.emails && src.response
      ? db.emailMessage.findMany({
          where: { direction: "INBOUND", entityType: src.response, entityId: id },
          orderBy: { createdAt: "asc" },
          take: 500,
          select: { id: true, subject: true, textBody: true, fromAddress: true, createdAt: true },
        })
      : [],
  ]);
  const grouped = new Map<string, ConversationEntry & { kind: "email" | "system" }>();
  for (const m of mails) {
    // Bcc is never shown: only the people the mail itself names.
    const named = [...m.toAddresses, ...m.ccAddresses];
    const key = `${m.entityType}|${m.subject}|${m.textBody ?? ""}|${m.createdAt.toISOString()}`;
    const seen = grouped.get(key);
    if (seen) seen.to = [...new Set([...seen.to, ...named])];
    else grouped.set(key, { kind: m.entityType === src.notification ? "email" : "system", id: m.id, at: m.createdAt, subject: m.subject, body: m.textBody ?? "", to: [...new Set(named)] });
  }
  const entries: ConversationEntry[] = [
    ...notes.map((n) => ({ kind: "note" as const, id: n.id, at: n.createdAt, author: n.author?.name ?? null, authorId: n.authorId, body: n.body })),
    ...grouped.values(),
    ...responses.map((r) => ({ kind: "response" as const, id: r.id, at: r.createdAt, subject: r.subject, body: stripQuotedReply(r.textBody ?? ""), from: r.fromAddress })),
  ];
  return entries.sort((a, b) => a.at.getTime() - b.at.getTime());
}
