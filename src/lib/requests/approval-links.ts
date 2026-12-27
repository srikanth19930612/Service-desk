// Phase 343: Approve and Reject buttons in request approval emails, as the reference's approval
// mails offer. A button only opens My approvals with that request's approval first and the decision
// chosen; the approver signs in and presses Submit decision. Opening the link changes nothing (mail
// scanners open every link), and it gives nobody else a say: the page lists only the signed-in
// person's own pending approvals. Phase 348 gives problem, change and release approval emails the same
// buttons (src/lib/approval-mail.ts), each record kind with its own address parameter. Phase 349 puts
// them in the change and release mails that reach CAB voters and stage sign-off approvers
// (src/lib/decision-buttons.ts): Approve and Reject for a vote, one Sign off for a sign-off.
import { appUrl } from "@/lib/mail/outbox";
import { escapeHtml } from "@/lib/rich-text/text";

export const EMAIL_DECISIONS = { approve: "APPROVED", reject: "REJECTED" } as const;
export type EmailDecision = keyof typeof EMAIL_DECISIONS;

/**
 * Phase 348: the records whose approval emails carry the buttons. Each has its own address
 * parameter (?request=, ?problem=, ?change=, ?release=), since each module numbers its own records.
 */
export const EMAIL_RECORDS = ["request", "problem", "change", "release"] as const;
export type EmailRecord = (typeof EMAIL_RECORDS)[number];
export const EMAIL_RECORD_LABEL: Record<EmailRecord, string> = { request: "Request", problem: "Problem", change: "Change", release: "Release" };

/** The placeholder whose paragraph becomes the two buttons in the HTML mail. */
export const BUTTONS_PLACEHOLDER = "approval.buttons";

export const recordDecisionUrl = (kind: EmailRecord, number: number, decision: EmailDecision) => `${appUrl()}/approvals?${kind}=${number}&decision=${decision}`;
export const approvalDecisionUrl = (number: number, decision: EmailDecision) => recordDecisionUrl("request", number, decision);

/** The plain-text mail's version of the buttons. */
export const recordButtonsText = (kind: EmailRecord, number: number) => `Approve: ${recordDecisionUrl(kind, number, "approve")}\nReject: ${recordDecisionUrl(kind, number, "reject")}`;
export const approvalButtonsText = (number: number) => recordButtonsText("request", number);

const buttonHtml = (label: string, url: string, colour: string) =>
  `<a class="btn" href="${escapeHtml(url)}" style="background:${colour};color:#fff;padding:12px 26px;border-radius:8px;font-weight:600;text-decoration:none;display:inline-block;margin:0 10px 10px 0">${label}</a>`;

/** The two buttons of the HTML mail, built from the record's kind and number alone (never from template values). */
export function recordButtonsHtml(kind: EmailRecord, number: number) {
  return `<p style="margin:16px 0">${buttonHtml("Approve", recordDecisionUrl(kind, number, "approve"), "#15803d")}${buttonHtml("Reject", recordDecisionUrl(kind, number, "reject"), "#b91c1c")}</p>`;
}
export const approvalButtonsHtml = (number: number) => recordButtonsHtml("request", number);

/**
 * Phase 349: My approvals with the record's waiting decisions first and no decision chosen. A stage
 * sign-off has nothing to choose, so its one button opens this.
 */
export const recordFocusUrl = (kind: EmailRecord, number: number) => `${appUrl()}/approvals?${kind}=${number}`;
export const signOffButtonText = (kind: EmailRecord, number: number) => `Sign off: ${recordFocusUrl(kind, number)}`;
export function signOffButtonHtml(kind: EmailRecord, number: number) {
  return `<p style="margin:16px 0">${buttonHtml("Sign off", recordFocusUrl(kind, number), "#15803d")}</p>`;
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

export type RecordFocus = { kind: EmailRecord; number: number; decision: "APPROVED" | "REJECTED" | null };

/**
 * Phase 348: what My approvals was opened for from any approval email: exactly one of ?request=,
 * ?problem=, ?change= or ?release= with a number, and the decision when it is a known one. No record,
 * or more than one, focuses nothing. Pure.
 */
export function parseRecordFocus(sp: Partial<Record<EmailRecord | "decision", string | string[]>>): RecordFocus | null {
  const given = EMAIL_RECORDS.filter((k) => sp[k] !== undefined);
  if (given.length !== 1) return null;
  const kind = given[0];
  const focus = parseEmailFocus({ request: sp[kind], decision: sp.decision });
  return focus ? { kind, ...focus } : null;
}

/**
 * The person's own pending approvals of one kind with the email's record first. Only the list given
 * is looked at, so a number that is not among them shows nothing about that record; another kind's
 * record of the same number is never focused. Pure.
 */
export function focusOn<T>(pending: T[], focus: RecordFocus | null, kind: EmailRecord, numberOf: (a: T) => number): { list: T[]; focused: Set<T> } {
  if (!focus || focus.kind !== kind) return { list: pending, focused: new Set() };
  const hit = pending.filter((a) => numberOf(a) === focus.number);
  return { list: [...hit, ...pending.filter((a) => !hit.includes(a))], focused: new Set(hit) };
}

/**
 * The person's own pending request approvals with the email's request first. Only the list given is
 * looked at, so a number that is not among them shows nothing about that request. Pure.
 */
export function focusApprovals<T extends { stage: { request: { number: number } } }>(pending: T[], focus: { kind?: EmailRecord; number: number } | null): { list: T[]; focused: Set<T> } {
  return focusOn(pending, focus ? { kind: focus.kind ?? "request", number: focus.number, decision: null } : null, "request", (a) => a.stage.request.number);
}

/**
 * Phase 349: the person's stage sign-offs (changes' and releases' in one list) with the email's record
 * first, matched by module as well as number: ?change=12 never focuses release 12's sign-off. Pure.
 */
export function focusSignOffs<T extends { module: "CHANGE" | "RELEASE"; number: number }>(list: T[], focus: RecordFocus | null): { list: T[]; focused: Set<T> } {
  const wanted = focus?.kind === "change" ? "CHANGE" : focus?.kind === "release" ? "RELEASE" : null;
  if (!focus || !wanted) return { list, focused: new Set() };
  return focusOn(list, focus, focus.kind, (s) => (s.module === wanted ? s.number : -1));
}

/**
 * Phase 349: the order of My approvals' sections. Those holding a card the email focused come first
 * (in the usual order), so the focused card sits right under the page's status line; with none, the
 * email's kind comes first, as in Phase 348. Pure.
 */
export function sectionOrder<K extends string>(order: readonly K[], focused: ReadonlySet<K>, emailKind: K | null): K[] {
  if (focused.size) return [...order.filter((k) => focused.has(k)), ...order.filter((k) => !focused.has(k))];
  if (emailKind && order.includes(emailKind)) return [emailKind, ...order.filter((k) => k !== emailKind)];
  return [...order];
}
