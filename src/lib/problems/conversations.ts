// A problem's Conversations tab: its notes, the emails sent from it with "Send notification",
// replies to them, and the system notifications (assignment, approvals, closure and other
// automatic mails), oldest first. Phase 200 moved the timeline itself to record-conversations.ts,
// which changes and releases share.
import { recordConversations, type ConversationEntry, type ConversationFilter } from "@/lib/record-conversations";

export type { ConversationEntry, ConversationFilter } from "@/lib/record-conversations";

/** Emails sent by hand from the problem ("Send notification"). */
export const PROBLEM_NOTIFICATION = "ProblemNotification";

export function problemConversations(problemId: string, filter: ConversationFilter): Promise<ConversationEntry[]> {
  return recordConversations({ owner: { kind: "problem", id: problemId }, notification: PROBLEM_NOTIFICATION, system: "Problem", response: "ProblemResponse" }, filter);
}
