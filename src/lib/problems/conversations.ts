// A problem's Conversations tab: its notes, the emails sent from it with "Send notification",
// and the system notifications (assignment, approvals, closure and other automatic mails),
// oldest first. Emails sent one per requester at once read as one entry with all recipients.
import { db } from "@/lib/db";
import { stripQuotedReply } from "@/lib/requests/email-utils";

/** Emails sent by hand from the problem ("Send notification"). */
export const PROBLEM_NOTIFICATION = "ProblemNotification";

export type ConversationFilter = { emails: boolean; system: boolean; notes: boolean };
export type ConversationEntry =
  | { kind: "note"; id: string; at: Date; author: string | null; authorId: string | null; body: string }
  | { kind: "email" | "system"; id: string; at: Date; subject: string; body: string; to: string[] }
  | { kind: "response"; id: string; at: Date; subject: string; body: string; from: string };

export async function problemConversations(problemId: string, filter: ConversationFilter): Promise<ConversationEntry[]> {
  const types = [...(filter.emails ? [PROBLEM_NOTIFICATION] : []), ...(filter.system ? ["Problem"] : [])];
  const [notes, mails, responses] = await Promise.all([
    filter.notes ? db.workNote.findMany({ where: { problemId }, orderBy: { createdAt: "asc" }, take: 500, include: { author: { select: { name: true } } } }) : [],
    types.length
      ? db.emailMessage.findMany({
          where: { direction: "OUTBOUND", entityType: { in: types }, entityId: problemId },
          orderBy: { createdAt: "asc" },
          take: 500,
          select: { id: true, entityType: true, subject: true, textBody: true, toAddresses: true, createdAt: true },
        })
      : [],
    // Replies to the problem's emails ("new response"), with the emails.
    filter.emails
      ? db.emailMessage.findMany({
          where: { direction: "INBOUND", entityType: "ProblemResponse", entityId: problemId },
          orderBy: { createdAt: "asc" },
          take: 500,
          select: { id: true, subject: true, textBody: true, fromAddress: true, createdAt: true },
        })
      : [],
  ]);
  const grouped = new Map<string, ConversationEntry & { kind: "email" | "system" }>();
  for (const m of mails) {
    const key = `${m.entityType}|${m.subject}|${m.textBody ?? ""}|${m.createdAt.toISOString()}`;
    const seen = grouped.get(key);
    if (seen) seen.to = [...new Set([...seen.to, ...m.toAddresses])];
    else grouped.set(key, { kind: m.entityType === PROBLEM_NOTIFICATION ? "email" : "system", id: m.id, at: m.createdAt, subject: m.subject, body: m.textBody ?? "", to: [...m.toAddresses] });
  }
  const entries: ConversationEntry[] = [
    ...notes.map((n) => ({ kind: "note" as const, id: n.id, at: n.createdAt, author: n.author?.name ?? null, authorId: n.authorId, body: n.body })),
    ...grouped.values(),
    ...responses.map((r) => ({ kind: "response" as const, id: r.id, at: r.createdAt, subject: r.subject, body: stripQuotedReply(r.textBody ?? ""), from: r.fromAddress })),
  ];
  return entries.sort((a, b) => a.at.getTime() - b.at.getTime());
}
