// Phase 439: the look of every mail a customer gets about their request. One card on a quiet page:
// the organisation's logo and name, the request's number, a heading, the words, the request's details
// and a button. Built from tables with the style on each tag, because mail programs read little
// else; the small style sheet only adds phones and dark mode for those that do. Pure.
import { nameSpan } from "@/lib/instance-name";

/** The organisation's colour (Setup > Appearance) as mail programs can read it: white on it reads well. */
export const MAIL_ACCENTS = { indigo: "#5d34dc", blue: "#1447e6", teal: "#006b63", violet: "#7008e7", rose: "#c70036" } as const;
export type MailAccent = keyof typeof MAIL_ACCENTS;

/** A lighter shade of each, for words and lines on a dark page. */
const ON_DARK: Record<MailAccent, string> = { indigo: "#a78bfa", blue: "#7cb0ff", teal: "#4fd1c5", violet: "#c4a1ff", rose: "#ff8fa8" };

export type MailBlock =
  /** Words: a blank line apart is another block; single line breaks are kept. */
  | { kind: "text"; text: string }
  /** Formatted text, cleaned and made ready for mail before it comes here. */
  | { kind: "html"; html: string }
  /** What was done, set apart from the rest. */
  | { kind: "quote"; title: string; html: string }
  | { kind: "details"; rows: MailRow[] }
  | { kind: "button"; label: string; url: string };

/** One line of the details card; `dot` is the status's own colour. */
export type MailRow = { label: string; value: string; dot?: string };

export type CustomerMail = {
  subject: string;
  /** Above the heading: the request's number. */
  reference: string;
  heading: string | null;
  blocks: MailBlock[];
  /** Shown by mail lists beside the subject. */
  preview: string;
  instanceName: string;
  /** A public address of the logo, or none. */
  logo: string | null;
  accent: MailAccent;
  /** The last line of the footer. */
  footnote: string;
};

const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const escapeMail = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Words as HTML: escaped, with their line breaks. */
export const mailLines = (s: string) => escapeMail(s).replace(/\n/g, "<br>");

const SAFE_COLOR = /^#[0-9a-f]{6}$/i;

function block(b: MailBlock, accent: string): string {
  switch (b.kind) {
    case "text":
      return `<p class="ink" style="margin:0 0 16px;${FONT};font-size:15px;line-height:24px;color:#1f2937">${mailLines(b.text)}</p>`;
    case "html":
      return `<div class="ink rich" style="margin:0 0 16px;${FONT};font-size:15px;line-height:24px;color:#1f2937">${b.html}</div>`;
    case "quote":
      return (
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr>` +
        `<td class="line" width="3" bgcolor="${accent}" style="width:3px;background-color:${accent};font-size:0;line-height:0">&nbsp;</td>` +
        `<td style="padding:2px 0 2px 16px"><p class="soft" style="margin:0 0 4px;${FONT};font-size:13px;line-height:18px;color:#5b6472">${escapeMail(b.title)}</p>` +
        `<div class="ink rich" style="${FONT};font-size:15px;line-height:24px;color:#1f2937">${b.html}</div></td></tr></table>`
      );
    case "details": {
      const rows = b.rows.map((r, i) => {
        const line = i ? "border-top:1px solid #e5e8ee;" : "";
        const dot = r.dot && SAFE_COLOR.test(r.dot) ? `<span style="color:${r.dot}">&#9679;</span>&nbsp;` : "";
        return (
          `<tr><td class="soft rule label" width="32%" valign="top" style="${line}padding:10px 8px 10px 16px;${FONT};font-size:13px;line-height:20px;color:#5b6472">${escapeMail(r.label)}</td>` +
          `<td class="ink rule" valign="top" style="${line}padding:10px 16px 10px 8px;${FONT};font-size:14px;line-height:20px;color:#1f2937;font-weight:600;word-break:break-word">${dot}${escapeMail(r.value)}</td></tr>`
        );
      });
      return `<table role="presentation" class="panel" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f6f7fa" style="margin:4px 0 20px;background-color:#f6f7fa;border:1px solid #e5e8ee;border-radius:8px">${rows.join("")}</table>`;
    }
    case "button":
      return (
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px"><tr>` +
        `<td align="center" bgcolor="${accent}" style="background-color:${accent};border-radius:6px;mso-padding-alt:12px 22px">` +
        `<a href="${escapeMail(b.url)}" target="_blank" style="display:inline-block;padding:12px 22px;${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:6px"><span style="color:#ffffff">${escapeMail(b.label)}</span></a></td></tr></table>`
      );
  }
}

/** Phones, and mail programs with a dark page. Outlook on the web marks its own dark mode with data-ogsc. */
function styleSheet(accent: MailAccent) {
  const dark = (p: string) =>
    [
      `${p}.page{background-color:#10131a!important}`,
      `${p}.card{background-color:#1a1f29!important;border-color:#2c3342!important}`,
      `${p}.panel{background-color:#222836!important;border-color:#323a4b!important}`,
      `${p}.rule{border-color:#323a4b!important}`,
      `${p}.ink,${p}.ink p,${p}.ink li,${p}.ink td,${p}.ink th{color:#e8ebf1!important}`,
      `${p}.rich th{background-color:#2c3342!important}`,
      `${p}.soft{color:#a7b0c0!important}`,
      `${p}.mark{color:${ON_DARK[accent]}!important}`,
      `${p}.line{background-color:${ON_DARK[accent]}!important}`,
    ].join("");
  return (
    `body{margin:0;padding:0;-webkit-text-size-adjust:100%}` +
    `@media only screen and (max-width:480px){.page{padding:0!important}.card{border-radius:0!important;border-left:0!important;border-right:0!important}.pad{padding-left:20px!important;padding-right:20px!important}.head{font-size:20px!important;line-height:28px!important}}` +
    `@media (prefers-color-scheme:dark){${dark("")}}` +
    dark("[data-ogsc] ")
  );
}

/** The whole HTML mail. The name stays marked (see nameSpan), so the sender puts in today's. */
export function renderCustomerMail(mail: CustomerMail): string {
  const accent = MAIL_ACCENTS[mail.accent];
  // The logo sits on white, so a dark one can be seen on a dark page too; the name stays as words, as
  // many mail programs show no pictures until asked.
  const logo = mail.logo
    ? `<td valign="middle" style="padding:0 12px 0 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:4px;border-radius:6px"><img src="${escapeMail(mail.logo)}" height="32" alt="" style="display:block;height:32px;width:auto;max-width:160px;border:0"></td></tr></table></td>`
    : "";
  const heading = mail.heading
    ? `<h1 class="ink head" style="margin:0 0 18px;${FONT};font-size:22px;line-height:30px;font-weight:600;color:#111827">${escapeMail(mail.heading)}</h1>`
    : "";
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeMail(mail.subject)}</title><style>${styleSheet(mail.accent)}</style></head>` +
    `<body class="page" bgcolor="#eef1f5" style="margin:0;padding:0;background-color:#eef1f5">` +
    `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#eef1f5">${escapeMail(mail.preview)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="page" bgcolor="#eef1f5" style="background-color:#eef1f5"><tr><td align="center" class="page" style="padding:28px 12px">` +
    `<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="card" bgcolor="#ffffff" style="max-width:600px;background-color:#ffffff;border:1px solid #dfe4ec;border-radius:10px;text-align:left">` +
    `<tr><td class="pad" style="padding:24px 32px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${logo}<td valign="middle" class="ink" style="${FONT};font-size:16px;line-height:22px;font-weight:600;color:#111827">${nameSpan(mail.instanceName)}</td></tr></table></td></tr>` +
    `<tr><td class="pad" style="padding:24px 32px 12px"><p class="mark" style="margin:0 0 ${mail.heading ? 6 : 14}px;${FONT};font-size:13px;line-height:18px;font-weight:600;color:${accent}">Request ${escapeMail(mail.reference)}</p>${heading}${mail.blocks.map((b) => block(b, accent)).join("")}</td></tr>` +
    `<tr><td class="pad rule" style="padding:16px 32px 22px;border-top:1px solid #e5e8ee"><p class="soft" style="margin:0;${FONT};font-size:12px;line-height:18px;color:#5b6472">${mailLines(mail.footnote)}</p></td></tr></table>` +
    `<!--[if mso]></td></tr></table><![endif]-->` +
    `</td></tr></table></body></html>`
  );
}
