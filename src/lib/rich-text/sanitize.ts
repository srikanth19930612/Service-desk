// Phase 169: rich text on the server. Every formatted value is cleaned here before it is stored,
// and its plain text is derived here too: the browser's own plain text is never trusted.
// Server side only (sanitize-html is large); the browser uses src/lib/rich-text/text.ts.
import sanitizeHtml from "sanitize-html";
import { Parser } from "htmlparser2";
import { isPictureId, PICTURE_TEXT } from "./pictures";
import { htmlFieldName } from "./text";

/** HTML longer than this is not kept (the plain text still is, under its own limit). */
export const MAX_RICH_HTML = 200_000;

/** A cell's colspan and rowspan, kept only as small whole numbers above 1. */
function spans(attribs: Record<string, string>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const name of ["colspan", "rowspan"] as const) {
    const n = Number(attribs[name]);
    if (Number.isInteger(n) && n > 1 && n <= 50) kept[name] = String(n);
  }
  return kept;
}

const OPTIONS: sanitizeHtml.IOptions = {
  // The tags the editor makes. Anything else is dropped, keeping its text.
  // Phase 419: tables too, as pasted from a spreadsheet: rows and cells, with nothing of their look.
  allowedTags: ["p", "br", "strong", "em", "u", "s", "code", "pre", "blockquote", "ul", "ol", "li", "a", "hr", "h2", "h3", "table", "thead", "tbody", "tr", "th", "td"],
  // rel and target are set by the link transform below, never taken from the input.
  allowedAttributes: { a: ["href", "rel", "target"], ol: ["start"], th: ["colspan", "rowspan"], td: ["colspan", "rowspan"] },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  // Scripts, styles, frames and drawings go with their content; other unknown tags keep their text.
  disallowedTagsMode: "discard",
  nonTextTags: ["script", "style", "textarea", "option", "noscript", "title", "head", "iframe", "object", "svg", "math", "template", "caption", "colgroup"],
  transformTags: {
    b: "strong",
    i: "em",
    strike: "s",
    del: "s",
    h1: "h2",
    h4: "h3",
    h5: "h3",
    h6: "h3",
    tfoot: "tbody",
    th: (tagName, attribs) => ({ tagName, attribs: spans(attribs) }),
    td: (tagName, attribs) => ({ tagName, attribs: spans(attribs) }),
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...(attribs.href ? { href: attribs.href.trim() } : {}), rel: "noopener noreferrer nofollow", target: "_blank" },
    }),
  },
};

export type CleanOptions = {
  /**
   * Phase 420: keep pictures. Only for a field whose service places them (src/lib/rich-text/pictures.ts):
   * an <img> is kept as a pointer to a file of the record, never with an address of its own.
   */
  pictures?: boolean;
};

/** What stays of an <img>: the attachment or posted picture it points at, and its description. */
function pictureAttribs(attribs: Record<string, string>): Record<string, string> {
  const kept: Record<string, string> = {};
  if (isPictureId(attribs["data-attachment"])) kept["data-attachment"] = attribs["data-attachment"];
  else if (/^\d{1,2}$/.test(attribs["data-inline"] ?? "")) kept["data-inline"] = String(Number(attribs["data-inline"]));
  // No square brackets: a description must never read as an @[Name] mention, which pages mark up inside the HTML.
  const alt = (attribs.alt ?? "").replace(/[[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (alt) kept.alt = alt;
  return kept;
}

const WITH_PICTURES: sanitizeHtml.IOptions = {
  ...OPTIONS,
  allowedTags: [...(OPTIONS.allowedTags as string[]), "img"],
  allowedAttributes: { ...(OPTIONS.allowedAttributes as Record<string, string[]>), img: ["data-attachment", "data-inline", "alt"] },
  transformTags: { ...OPTIONS.transformTags, img: (tagName, attribs) => ({ tagName, attribs: pictureAttribs(attribs) }) },
  // A picture that points at nothing of ours (one copied from a web page, say) goes.
  exclusiveFilter: (frame) => frame.tag === "img" && !frame.attribs["data-attachment"] && !frame.attribs["data-inline"],
};

/** Cleans editor (or any) HTML down to the tags and links the desk shows. */
export function sanitizeRichHtml(html: string, options: CleanOptions = {}): string {
  return sanitizeHtml(html, options.pictures ? WITH_PICTURES : OPTIONS).trim();
}


const BLOCKS = new Set(["p", "h2", "h3", "blockquote", "pre", "hr"]);

/**
 * The plain text of (sanitized) HTML, for search, conditions, exports, the text part of mails
 * and notification variables: paragraphs separated by a blank line, list items on their own
 * lines ("- " or "1. "), and a link's address after its text when they differ.
 */
export function htmlToText(html: string): string {
  let out = "";
  const lists: { ordered: boolean; n: number }[] = [];
  let pre = 0;
  let itemParagraphs = 0;
  // Phase 419: inside a table each row is a line and its cells are parted by " | ".
  let cells = 0;
  let inCell = 0;
  let cellParagraphs = 0;
  const links: { href: string; start: number }[] = [];
  const trimEnd = () => {
    out = out.replace(/[ \t]+$/, "");
  };
  const blankLine = () => {
    trimEnd();
    if (out && !out.endsWith("\n\n")) out += out.endsWith("\n") ? "\n" : "\n\n";
  };
  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (name === "ul" || name === "ol") {
          if (!lists.length) blankLine();
          const start = Number(attribs.start);
          lists.push({ ordered: name === "ol", n: name === "ol" && Number.isInteger(start) && start > 0 ? start - 1 : 0 });
        } else if (name === "li") {
          const list = lists[lists.length - 1];
          trimEnd();
          if (out && !out.endsWith("\n")) out += "\n";
          out += `${"  ".repeat(Math.max(0, lists.length - 1))}${list?.ordered ? `${++list.n}. ` : "- "}`;
          itemParagraphs = 0;
        } else if (name === "table") {
          blankLine();
        } else if (name === "tr") {
          trimEnd();
          if (out && !out.endsWith("\n")) out += "\n";
          cells = 0;
        } else if (name === "td" || name === "th") {
          trimEnd();
          if (cells++ > 0) out += " | ";
          inCell++;
          cellParagraphs = 0;
        } else if (name === "p" && inCell && !lists.length) {
          // A cell's paragraphs stay on the row's line.
          if (cellParagraphs++ > 0) {
            trimEnd();
            out += " ";
          }
        } else if (name === "p" && lists.length) {
          // A list item's paragraphs: the first follows the bullet, later ones start a new line.
          if (itemParagraphs++ > 0) {
            trimEnd();
            out += `\n${"  ".repeat(lists.length)}`;
          }
        } else if (BLOCKS.has(name)) {
          blankLine();
          if (name === "pre") pre++;
          if (name === "hr") out += "---";
        } else if (name === "br") {
          trimEnd();
          out += "\n";
        } else if (name === "a") {
          links.push({ href: attribs.href ?? "", start: out.length });
        } else if (name === "img" && (attribs["data-attachment"] || attribs["data-inline"])) {
          out += PICTURE_TEXT;
        }
      },
      ontext(raw) {
        if (pre) {
          out += raw;
          return;
        }
        let text = raw.replace(/\s+/g, " ");
        if (!out || /\s$/.test(out)) text = text.trimStart();
        out += text;
      },
      onclosetag(name) {
        if (name === "a") {
          const link = links.pop();
          if (link?.href) {
            const shown = out.slice(link.start).trim();
            const bare = link.href.replace(/^mailto:/i, "");
            if (shown && shown !== link.href && shown !== bare) out += ` (${bare})`;
            else if (!shown) out += bare;
          }
        } else if (name === "ul" || name === "ol") {
          lists.pop();
          if (!lists.length) blankLine();
        } else if (name === "td" || name === "th") {
          inCell = Math.max(0, inCell - 1);
        } else if (name === "table") {
          blankLine();
        } else if (name === "p" && (lists.length || inCell)) {
          // Inside a list item or a table cell: what follows stays with it.
        } else if (BLOCKS.has(name)) {
          if (name === "pre") pre--;
          blankLine();
        }
      },
    },
    { decodeEntities: true },
  );
  parser.write(html);
  parser.end();
  return out
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The formatting to store beside a text: cleaned again, and kept only when its text is that
 * text (else the plain text wins and the formatting is dropped). Services call this, so no path
 * can store HTML that was not cleaned or that shows other words than the stored text.
 */
export function htmlFor(text: string | null | undefined, html: string | null | undefined, options: CleanOptions = {}): string | null {
  if (!html) return null;
  const clean = sanitizeRichHtml(html, options);
  if (!clean || clean.length > MAX_RICH_HTML) return null;
  const own = htmlToText(clean);
  return own && own === (text ?? "") ? clean : null;
}

export type RichValue = { text: string; html: string | null };

/** Cleans posted HTML and derives its text; an empty editor gives empty text and no HTML. */
export function richFromHtml(html: string, options: CleanOptions = {}): RichValue {
  const clean = sanitizeRichHtml(html, options);
  const text = htmlToText(clean);
  if (!text) return { text: "", html: null };
  return { text, html: clean.length > MAX_RICH_HTML ? null : clean };
}

/**
 * For a form posted by the rich-text editor: when the field's HTML came with it, cleans it,
 * puts the derived plain text in place of the posted plain text (so the action's own parsing
 * reads the server's text, never the browser's), and returns the HTML to store (null for an
 * empty editor). Without HTML (a plain form, a script) it returns undefined and leaves the plain
 * text as posted: the database then clears any older formatting when the text changes.
 */
export function takeRichText(formData: FormData, name: string, options: CleanOptions = {}): string | null | undefined {
  const posted = formData.get(htmlFieldName(name));
  formData.delete(htmlFieldName(name));
  if (typeof posted !== "string") return undefined;
  const { text, html } = richFromHtml(posted, options);
  formData.set(name, text);
  return html;
}
