// Phase 343: Approve and Reject buttons in request approval emails, as the reference's approval
// mails offer. A button only opens My approvals with that request's approval first and the decision
// chosen; the approver signs in and presses Submit decision. Opening the link changes nothing (mail
// scanners open every link), and it gives nobody else a say: the page lists only the signed-in
// person's own pending approvals.
import { appUrl } from "@/lib/mail/outbox";
import { escapeHtml } from "@/lib/rich-text/text";

export const EMAIL_DECISIONS = { approve: "APPROVED", reject: "REJECTED" } as const;
export type EmailDecision = keyof typeof EMAIL_DECISIONS;

/** The placeholder whose paragraph becomes the two buttons in the HTML mail. */
export const BUTTONS_PLACEHOLDER = "approval.buttons";

export const approvalDecisionUrl = (number: number, decision: EmailDecision) => `${appUrl()}/approvals?request=${number}&decision=${decision}`;

/** The plain-text mail's version of the buttons. */
export const approvalButtonsText = (number: number) => `Approve: ${approvalDecisionUrl(number, "approve")}\nReject: ${approvalDecisionUrl(number, "reject")}`;

/** The two buttons of the HTML mail, built from the request number alone (never from template values). */
export function approvalButtonsHtml(number: number) {
  const button = (label: string, url: string, colour: string) =>
    `<a href="${escapeHtml(url)}" style="background:${colour};color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block;margin:0 8px 8px 0">${label}</a>`;
  return `<p style="margin:16px 0">${button("Approve", approvalDecisionUrl(number, "approve"), "#15803d")}${button("Reject", approvalDecisionUrl(number, "reject"), "#b91c1c")}</p>`;
}

/**
 * What My approvals was opened for from an email: a request number and, when given, the decision to
 * choose. Anything else in the address is ignored. Pure.
 */
export function parseEmailFocus(sp: { request?: string | string[]; decision?: string | string[] }): { number: number; decision: "APPROVED" | "REJECTED" | null } | null {
  const raw = typeof sp.request === "string" ? sp.request.trim() : "";
  if (!/^\d{1,9}$/.test(raw)) return null;
  const d = typeof sp.decision === "string" && Object.hasOwn(EMAIL_DECISIONS, sp.decision) ? EMAIL_DECISIONS[sp.decision as EmailDecision] : null;
  return { number: Number(raw), decision: d };
}

/**
 * The person's own pending request approvals with the email's request first. Only the list given is
 * looked at, so a number that is not among them shows nothing about that request. Pure.
 */
export function focusApprovals<T extends { stage: { request: { number: number } } }>(pending: T[], focus: { number: number } | null): { list: T[]; focused: Set<T> } {
  if (!focus) return { list: pending, focused: new Set() };
  const hit = pending.filter((a) => a.stage.request.number === focus.number);
  return { list: [...hit, ...pending.filter((a) => !hit.includes(a))], focused: new Set(hit) };
}
