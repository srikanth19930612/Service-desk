// Phase 169: rich text. Helpers that run in the browser and on the server alike (no
// dependencies). Formatted fields keep two columns: the plain text, which search, conditions,
// exports and notification variables read, and the sanitized HTML (src/lib/rich-text/sanitize.ts),
// which pages and mails show when it is there.

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Plain text as editor HTML: blank lines start a new paragraph, single line breaks stay line
 * breaks. Used to open an old (plain) value in the editor and to show it among formatted ones.
 */
export function textToHtml(text: string | null | undefined): string {
  const t = (text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!t) return "";
  return t
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** The HTML to open in an editor: the formatted value when there is one, else the plain text. */
export function editorHtml(text: string | null | undefined, html: string | null | undefined): string {
  return html || textToHtml(text);
}

/** The name of the hidden field that carries a rich-text field's HTML next to its plain text. */
export const htmlFieldName = (name: string) => `${name}Html`;

/** The event a rich-text editor takes text from (a template picked beside it): detail `{ text }`. */
export const RICH_TEXT_INSERT = "rich-text-insert";

/** The event a rich-text editor sends up once the person first changes its text (also by a toolbar button, which sends no input event). */
export const RICH_TEXT_EDITED = "rich-text-edited";
