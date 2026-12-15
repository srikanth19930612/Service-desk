// Phase 348: the Approve and Reject buttons of Phase 343, in the emails that ask someone to decide a
// problem, change or release approval level (the level sent, a delegated approval, one taken back).
// As for requests, a button only opens My approvals with that record's approval first and the
// decision chosen; nothing is recorded until the approver presses Submit decision, and the page
// lists only the signed-in person's own approvals.
import { appUrl, renderEmailHtml } from "@/lib/mail/outbox";
import { escapeHtml } from "@/lib/rich-text/text";
import { recordButtonsHtml, recordButtonsText, type EmailRecord } from "@/lib/requests/approval-links";

export type LevelRecord = Exclude<EmailRecord, "request">;

/**
 * The text and HTML of one such email. The record's own link comes first in the text, so the bell
 * notice made from it still opens the record; then the two decision links, then all the approvals.
 * The buttons come from the kind and number alone.
 */
export function levelApprovalMail(input: { kind: LevelRecord; number: number; ref: string; recordUrl: string; subject: string; lead: string }) {
  const all = `${appUrl()}/approvals`;
  const text = `${input.lead}\n\n${input.ref}: ${input.recordUrl}\n\n${recordButtonsText(input.kind, input.number)}\n\nAll your approvals:\n${all}`;
  const link = (label: string, url: string) => `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
  const html = renderEmailHtml(input.subject, [
    input.lead,
    { html: recordButtonsHtml(input.kind, input.number) },
    { html: `<p style="margin:0">${link(`Open ${input.ref}`, input.recordUrl)} · ${link("All your approvals", all)}</p>` },
  ]);
  return { subject: input.subject, text, html };
}
