// Phase 439, new look in Phase 441: every mail a customer gets about their request. A banner in the
// organisation's colour says what happened and to which request; under it the stage it is at, the
// words, its details and a button. Built from tables with the style on each tag, because mail programs
// read little else; the small style sheet only adds phones and dark mode for those that do. Outlook
// on Windows draws no round corners: everything here also holds up square. Pure.
import { nameSpan } from "@/lib/instance-name";
import { FILES_NOTE_PLACE } from "@/lib/rich-text/mail-html";
import { HEX_COLOUR, softOn, type MailColours } from "./mail-colours";

export type MailBlock =
  /** Words: a blank line apart is another block; single line breaks are kept. */
  | { kind: "text"; text: string }
  /** Formatted text, cleaned and made ready for mail before it comes here. */
  | { kind: "html"; html: string }
  /** What was done, set apart from the rest. */
  | { kind: "quote"; title: string; html: string }
  | { kind: "details"; rows: MailRow[] }
  | { kind: "button"; label: string; url: string };

/** One detail; `dot` is the status's own colour, `inBanner` one the banner says already. */
export type MailRow = { label: string; value: string; dot?: string; inBanner?: boolean };

/** The stages a customer's request goes through, as the mail draws them. */
export const MAIL_STAGES = ["Received", "In progress", "Resolved", "Closed"] as const;

export type CustomerMail = {
  subject: string;
  /** In the banner's corner: the request's number. */
  reference: string;
  heading: string | null;
  /** What the request is about, as its requester wrote it. */
  about: string;
  /** Which of MAIL_STAGES it is at, from 1; null where that says nothing (cancelled, merged). Drawn with the details. */
  stage: number | null;
  blocks: MailBlock[];
  /** Shown by mail lists beside the subject. */
  preview: string;
  instanceName: string;
  /** A public address of the logo, or none. */
  logo: string | null;
  colours: MailColours;
  /** The last lines, under the card. */
  footnote: string;
};

export const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;

export const escapeMail = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Words as HTML: escaped, with their line breaks. */
export const mailLines = (s: string) => escapeMail(s).replace(/\n/g, "<br>");

/** Four short bars, the one the request is at in the mark's colour. */
function stages(stage: number, { main, mark }: MailColours) {
  const cells = MAIL_STAGES.map((name, i) => {
    const at = i + 1 === stage;
    const done = i < stage;
    const colour = at ? mark : done ? main : "#dfe2ea";
    return (
      `<td width="25%" valign="top" style="padding:0 ${i < MAIL_STAGES.length - 1 ? 6 : 0}px 0 0"><table ${TABLE} width="100%">` +
      `<tr><td height="4" class="${at ? "at" : done ? "done" : "todo"}" bgcolor="${colour}" style="height:4px;background-color:${colour};border-radius:2px;font-size:0;line-height:0">&nbsp;</td></tr>` +
      `<tr><td class="${done ? "ink" : "soft"}" style="padding:8px 0 0;${FONT};font-size:12px;line-height:16px;${at ? "font-weight:700;" : ""}color:${done ? "#1b1e27" : "#5f6575"}">${name}</td></tr></table></td>`
    );
  });
  return `<table cellpadding="0" cellspacing="0" border="0" role="img" aria-label="Stage ${stage} of ${MAIL_STAGES.length}: ${MAIL_STAGES[stage - 1]}" width="100%"><tr>${cells.join("")}</tr></table>`;
}

function block(b: MailBlock, colours: MailColours): string {
  switch (b.kind) {
    case "text":
      return `<p class="ink" style="margin:0 0 14px;${FONT};font-size:15px;line-height:24px;color:#2b2f3a">${mailLines(b.text)}</p>`;
    case "html":
      return `<div class="ink rich" style="margin:0 0 14px;${FONT};font-size:15px;line-height:24px;color:#2b2f3a">${b.html}</div>`;
    case "quote":
      return (
        `<table ${TABLE} width="100%" style="margin:4px 0 18px"><tr><td class="panel" bgcolor="#f0f7f2" style="background-color:#f0f7f2;border-radius:8px;padding:16px 18px">` +
        `<p class="good" style="margin:0 0 4px;${FONT};font-size:13px;line-height:18px;font-weight:600;color:#15603a">${escapeMail(b.title)}</p>` +
        `<div class="ink rich" style="${FONT};font-size:15px;line-height:24px;color:#2b2f3a">${b.html}</div></td></tr></table>`
      );
    case "details": {
      const shown = b.rows.filter((r) => !r.inBanner);
      if (!shown.length) return "";
      // Side by side, at most three in a line; four make two lines of two.
      const across = shown.length === 4 ? 2 : Math.min(3, shown.length);
      const lines: string[] = [];
      for (let i = 0; i < shown.length; i += across) {
        const cells = shown.slice(i, i + across).map((r) => {
          const dot = r.dot && HEX_COLOUR.test(r.dot) ? `<span style="color:${r.dot}">&#9679;</span>&nbsp;` : "";
          return (
            `<td valign="top" width="${Math.floor(100 / across)}%" style="padding:${i ? 14 : 0}px 12px 0 0"><p class="soft" style="margin:0 0 2px;${FONT};font-size:12px;line-height:18px;color:#5f6575">${escapeMail(r.label)}</p>` +
            `<p class="ink" style="margin:0;${FONT};font-size:14px;line-height:20px;font-weight:600;color:#1b1e27;word-break:break-word">${dot}${escapeMail(r.value)}</p></td>`
          );
        });
        while (cells.length < across) cells.push(`<td width="${Math.floor(100 / across)}%">&nbsp;</td>`);
        lines.push(`<tr>${cells.join("")}</tr>`);
      }
      return `<table ${TABLE} width="100%" style="margin:8px 0 22px"><tr><td class="rule" style="border-top:1px solid #e4e6ee;border-bottom:1px solid #e4e6ee;padding:16px 0"><table ${TABLE} width="100%">${lines.join("")}</table></td></tr></table>`;
    }
    case "button":
      return (
        `<table ${TABLE} style="margin:8px 0 14px"><tr>` +
        `<td align="center" class="button" bgcolor="${colours.main}" style="background-color:${colours.main};border-radius:8px;mso-padding-alt:14px 28px">` +
        `<a href="${escapeMail(b.url)}" target="_blank" style="display:inline-block;padding:14px 28px;${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px"><span class="label" style="color:#ffffff">${escapeMail(b.label)}</span></a></td></tr></table>`
      );
  }
}

/**
 * Phones, and mail programs with a dark page. Outlook on the web marks its own dark mode with data-ogsc.
 * On a dark page the button and the stages turn light: the organisation's colour may be a dark one.
 */
export const MAIL_STYLE_SHEET = (() => {
  const dark = (p: string) =>
    [
      `${p}.page{background-color:#10131a!important}`,
      `${p}.card{background-color:#1a1f29!important}`,
      `${p}.panel{background-color:#222836!important}`,
      `${p}.rule{border-color:#323a4b!important}`,
      `${p}.ink,${p}.ink p,${p}.ink li,${p}.ink td,${p}.ink th{color:#e8ebf1!important}`,
      `${p}.rich th{background-color:#2c3342!important}`,
      `${p}.soft{color:#a7b0c0!important}`,
      `${p}.good{color:#86d9a8!important}`,
      `${p}.at{background-color:#e8ebf1!important}`,
      `${p}.done{background-color:#7b8598!important}`,
      `${p}.todo{background-color:#323a4b!important}`,
      `${p}.button{background-color:#e8ebf1!important}`,
      `${p}.label{color:#111827!important}`,
    ].join("");
  return (
    `body{margin:0;padding:0;-webkit-text-size-adjust:100%}` +
    `@media only screen and (max-width:480px){.out{padding:0!important}.card,.banner{border-radius:0!important}.pad{padding-left:22px!important;padding-right:22px!important}.head{font-size:22px!important;line-height:29px!important}}` +
    `@media (prefers-color-scheme:dark){${dark("")}}` +
    dark("[data-ogsc] ")
  );
})();

/**
 * The logo's place in the banner. It sits on white, so any logo can be seen on any colour; the name
 * stays beside it as words, as many mail programs show no pictures until asked.
 */
export const logoCell = (logo: string | null) =>
  logo
    ? `<td width="42" valign="middle" style="padding:0 12px 0 0"><table ${TABLE}><tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:4px;border-radius:8px"><img src="${escapeMail(logo)}" height="34" alt="" style="display:block;height:34px;width:auto;max-width:160px;border:0"></td></tr></table></td>`
    : "";

/** The whole HTML mail. The name stays marked (see nameSpan), so the sender puts in today's. */
export function renderCustomerMail(mail: CustomerMail): string {
  const { colours } = mail;
  const soft = softOn(colours.main);
  const logo = logoCell(mail.logo);
  const showStages = mail.stage !== null && mail.blocks.some((b) => b.kind === "details");
  const banner =
    `<tr><td class="pad banner" bgcolor="${colours.main}" style="background-color:${colours.main};border-radius:14px 14px 0 0;padding:26px 36px 30px">` +
    `<table ${TABLE} width="100%"><tr>${logo}<td valign="middle" style="${FONT};font-size:16px;line-height:22px;font-weight:600;color:#ffffff">${nameSpan(mail.instanceName)}</td>` +
    `<td align="right" valign="middle" style="padding:0 0 0 12px;${FONT};font-size:14px;line-height:20px;font-weight:600;color:${soft};white-space:nowrap">${escapeMail(mail.reference)}</td></tr></table>` +
    `<h1 class="head" style="margin:28px 0 0;${FONT};font-size:27px;line-height:35px;font-weight:600;color:#ffffff;word-break:break-word">${escapeMail(mail.heading ?? mail.about)}</h1>` +
    (mail.heading ? `<p style="margin:6px 0 0;${FONT};font-size:15px;line-height:23px;color:${soft};word-break:break-word">${escapeMail(mail.about)}</p>` : "") +
    `</td></tr>`;
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeMail(mail.subject)}</title><style>${MAIL_STYLE_SHEET}</style></head>` +
    `<body class="page" bgcolor="#edeff4" style="margin:0;padding:0;background-color:#edeff4">` +
    `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#edeff4">${escapeMail(mail.preview)}</div>` +
    `<table ${TABLE} width="100%" class="page" bgcolor="#edeff4" style="background-color:#edeff4"><tr><td align="center" class="out" style="padding:32px 12px">` +
    `<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
    `<table ${TABLE} width="100%" class="card" bgcolor="#ffffff" style="max-width:600px;background-color:#ffffff;border-radius:14px;text-align:left">${banner}` +
    (showStages ? `<tr><td class="pad" style="padding:26px 36px 0">${stages(mail.stage!, colours)}</td></tr>` : "") +
    `<tr><td class="pad" style="padding:26px 36px 22px">${mail.blocks.map((b) => block(b, colours)).join("")}${FILES_NOTE_PLACE}</td></tr></table>` +
    `<table ${TABLE} width="100%" style="max-width:600px"><tr><td align="center" class="soft" style="padding:20px 24px 12px;${FONT};font-size:12px;line-height:19px;color:#5f6575"><b style="font-weight:600">${nameSpan(mail.instanceName)}</b><br>${mailLines(mail.footnote)}</td></tr></table>` +
    `<!--[if mso]></td></tr></table><![endif]-->` +
    `</td></tr></table></body></html>`
  );
}