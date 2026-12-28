// Phase 511: the mails the desk writes to its own people and to approvers (assigned, escalated, to
// approve, reminders, password links ...) look like the customers' (customer-layout.ts): a banner in
// the organisation's colour with its logo and name, the words on a card, one clear button. A mail is
// made without asking the settings, so it carries the standard colour and an empty place for the logo;
// `withMailLook` puts in the organisation's own when it is sent, as nameSpan does with the name. Pure.
import { nameSpan } from "@/lib/instance-name";
import { FILES_NOTE_PLACE } from "@/lib/rich-text/mail-html";
import { escapeMail, FONT, logoCell, MAIL_STYLE_SHEET, mailLines, TABLE } from "./customer-layout";
import { HEX_COLOUR, MAIL_ACCENTS } from "./mail-colours";

const MAIN = MAIL_ACCENTS.indigo;
const LOGO_PLACE = "<!--logo-->";
const mainCell = (attributes: string, style: string) => `<td data-mail-main ${attributes} bgcolor="${MAIN}" style="background-color:${MAIN};${style}">`;

/** Links in the words are light on a dark page; Approve, Reject and Sign off (`btn`) keep their white words (Phase 506). */
const STAFF_STYLES = (() => {
  const dark = (p: string) => `${p}.ink a{color:#a5b4fc!important}${p}.ink a.btn{color:#ffffff!important}`;
  return (
    `.ink{word-break:break-word}.ink img{max-width:100%;height:auto}` +
    `@media only screen and (max-width:480px){.card{border-radius:0!important}.head{font-size:20px!important;line-height:27px!important}}` +
    `@media (prefers-color-scheme:dark){${dark("")}}${dark("[data-ogsc] ")}`
  );
})();

/** An address in plain words becomes a link; the mark that ends its sentence stays outside. Takes escaped text. */
const linked = (escaped: string) =>
  escaped.replace(/https?:\/\/[^\s<]+/g, (found) => {
    const end = /(?:[.,;:!?)\]]|&quot;|&gt;)+$/.exec(found)?.[0] ?? "";
    const url = found.slice(0, found.length - end.length);
    return `<a href="${url}" style="color:#4338ca">${url}</a>${end}`;
  });

export type StaffParagraph = string | { html: string };

/** `small`: one line of small print under the button, such as why this mail came. */
export function renderStaffMail(title: string, paragraphs: StaffParagraph[], action?: { label: string; url: string }, small?: string): string {
  const words = `${FONT};font-size:15px;line-height:24px;color:#2b2f3a`;
  const body = paragraphs
    .map((p) => (typeof p === "string" ? `<p class="ink" style="margin:0 0 14px;${words}">${linked(mailLines(p.replace(/\r\n/g, "\n")))}</p>` : `<div class="ink rich" style="margin:0 0 14px;${words}">${p.html}</div>`))
    .join("");
  const button = action
    ? `<table ${TABLE} style="margin:10px 0 14px"><tr>${mainCell('align="center" class="button"', "border-radius:8px;mso-padding-alt:14px 28px")}` +
      `<a href="${escapeMail(action.url)}" target="_blank" style="display:inline-block;padding:14px 28px;${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px"><span class="label" style="color:#ffffff">${escapeMail(action.label)}</span></a></td></tr></table>`
    : "";
  const first = paragraphs.find((p): p is string => typeof p === "string" && Boolean(p.trim())) ?? "";
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeMail(title)}</title><style>${MAIL_STYLE_SHEET}${STAFF_STYLES}</style></head>` +
    `<body class="page" bgcolor="#edeff4" style="margin:0;padding:0;background-color:#edeff4">` +
    // What mail lists show beside the subject.
    `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#edeff4">${escapeMail(first.replace(/\s+/g, " ").trim().slice(0, 140))}</div>` +
    `<table ${TABLE} width="100%" class="page" bgcolor="#edeff4" style="background-color:#edeff4"><tr><td align="center" class="out" style="padding:32px 12px">` +
    `<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
    `<table ${TABLE} width="100%" class="card" bgcolor="#ffffff" style="max-width:600px;background-color:#ffffff;border-radius:14px;text-align:left">` +
    `<tr>${mainCell('class="pad banner"', "border-radius:14px 14px 0 0;padding:22px 36px 24px")}` +
    `<table ${TABLE}><tr>${LOGO_PLACE}<td valign="middle" style="${FONT};font-size:15px;line-height:22px;font-weight:600;color:#ffffff">${nameSpan()}</td></tr></table>` +
    `<h1 class="head" style="margin:18px 0 0;${FONT};font-size:22px;line-height:30px;font-weight:600;color:#ffffff;word-break:break-word">${escapeMail(title)}</h1></td></tr>` +
    `<tr><td class="pad" style="padding:26px 36px 22px">${body}${FILES_NOTE_PLACE}${button}${small ? `<p class="soft" style="margin:4px 0 0;${FONT};font-size:12px;line-height:18px;color:#5f6575">${escapeMail(small)}</p>` : ""}</td></tr></table>` +
    `<table ${TABLE} width="100%" style="max-width:600px"><tr><td align="center" class="soft" style="padding:20px 24px 12px;${FONT};font-size:12px;line-height:19px;color:#5f6575">${nameSpan()}</td></tr></table>` +
    `<!--[if mso]></td></tr></table><![endif]-->` +
    `</td></tr></table></body></html>`
  );
}

/** A mail on its way out, in the organisation's colour and with its logo. A mail of another layout has no such places and stays as it is. */
export function withMailLook(html: string, look: { main: string; logo: string | null }): string {
  const main = HEX_COLOUR.test(look.main) ? look.main : MAIN;
  return html
    .replace(/(<td data-mail-main [^>]*?bgcolor=")#[0-9a-f]{6}(" style="background-color:)#[0-9a-f]{6}/gi, (_, a: string, b: string) => `${a}${main}${b}${main}`)
    .replace(LOGO_PLACE, () => logoCell(look.logo));
}
