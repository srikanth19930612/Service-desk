// Phase 197: which form of a problem's Conversations tab its Actions opened. The reference's Send
// Notification, Notify Incident Technicians and Notify Incident Requesters open Send notification
// with the addresses, or the linked requests' technicians or requesters, chosen (`notify=`); Add
// Note opens Add note (`open=note`). Pure.
import type { PROBLEM_AUDIENCES } from "./notify";

export type ProblemAudience = keyof typeof PROBLEM_AUDIENCES;
const AUDIENCES = ["technicians", "requesters", "addresses"] as const satisfies readonly ProblemAudience[];
export type ConversationOpen = { form: "notify" | "note" | null; audience: ProblemAudience };

export function readConversationOpen(sp: Record<string, string | string[] | undefined>): ConversationOpen {
  const audience = (AUDIENCES as readonly unknown[]).includes(sp.notify) ? (sp.notify as ProblemAudience) : null;
  // Phase 200: a change's or release's Send notification opens with `open=notify`.
  const form = audience || sp.open === "notify" ? "notify" : sp.open === "note" ? "note" : null;
  return { form, audience: audience ?? "technicians" };
}
