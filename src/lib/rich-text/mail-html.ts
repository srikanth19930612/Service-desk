// Phase 419: formatted text on its way into a mail. Mail programs read no style sheet, so what a
// page styles with CSS needs its look written on each tag. Only the bare tags the cleaner leaves
// are touched (src/lib/rich-text/sanitize.ts): a tag that already carries a style is not one of them.
// Phase 420: a picture shows from the file the mail carries (cid:), never from the desk, which a
// mail program could not sign in to.
import { isPictureId } from "./pictures";

const TABLE = "border-collapse:collapse;margin:0 0 12px";
const CELL = "border:1px solid #cbd5e1;padding:4px 8px;vertical-align:top;text-align:left";
const HEAD = `${CELL};background:#f1f5f9;font-weight:bold`;
const PICTURE = "max-width:100%;height:auto;border:0";

/** The Content-ID a mail gives the file that holds a picture. Letters and digits only. */
export const pictureCid = (attachmentId: string) => `picture.${attachmentId}`;

/** The attachments whose pictures a mail's files carry, read from their Content-IDs. */
export function carriedPictures(files: { cid?: string }[] | undefined): string[] {
  return (files ?? []).flatMap((f) => (f.cid?.startsWith("picture.") ? [f.cid.slice("picture.".length)] : []));
}

/** A mail's HTML when files it shows in place are not sent after all (too large together): the picture is told in words. */
export function withoutPictures(mailHtml: string, cids: string[]): string {
  if (!cids.length) return mailHtml;
  const gone = new Set(cids);
  return mailHtml.replace(/<img src="cid:([A-Za-z0-9.]+)"[^>]*>/g, (tag, cid: string) => (gone.has(cid) ? "[picture]" : tag));
}

/**
 * Cleaned HTML for the HTML part of a mail: a table's borders and spacing written on its tags,
 * and each picture pointed at the file the mail carries for it. `carried` names the attachments
 * that mail carries; a picture it does not carry is told in words instead.
 */
export function mailReadyHtml(cleanHtml: string, carried: Iterable<string> = []): string {
  let html = cleanHtml;
  if (html.includes("<table")) {
    html = html
      .replace(/<table>/g, `<table cellspacing="0" cellpadding="0" style="${TABLE}">`)
      .replace(/<th((?: (?:colspan|rowspan)="\d+")*)>/g, (_, span: string) => `<th${span} style="${HEAD}">`)
      .replace(/<td((?: (?:colspan|rowspan)="\d+")*)>/g, (_, span: string) => `<td${span} style="${CELL}">`);
  }
  if (html.includes("<img")) {
    const has = new Set(carried);
    html = html.replace(/<img\b[^>]*>/g, (tag) => {
      const id = /\sdata-attachment="([^"]*)"/.exec(tag)?.[1];
      const alt = /\salt="([^"]*)"/.exec(tag)?.[1] ?? "";
      if (!id || !isPictureId(id) || !has.has(id)) return alt ? `[picture: ${alt}]` : "[picture]";
      return `<img src="cid:${pictureCid(id)}" alt="${alt}" style="${PICTURE}">`;
    });
  }
  return html;
}