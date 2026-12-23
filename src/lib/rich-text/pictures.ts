// Phase 420: pictures in formatted text (a screenshot pasted into a reply). A picture is a file of
// the record like any other attachment; the text only points at it:
//   <img data-inline="0">            as the editor posts it: the first picture sent with the form
//   <img data-attachment="<id>">     as it is stored: the attachment that holds it
// Nothing here trusts a file's name or stated type, and no address from outside is ever kept.
// Pure, and safe for the browser (the editor uses the limits and the address).

/** The kinds of picture taken, by their own first bytes, with the extension a pasted one is named with. */
export const PICTURE_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" } as const;
export type PictureType = keyof typeof PICTURE_TYPES;
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
export const MAX_PICTURES = 10;
/** All the pictures of one text together: a message's upload is limited as a whole. */
export const MAX_PICTURES_TOTAL_BYTES = 10 * 1024 * 1024;
/** What the editor's file chooser offers; the server decides by the bytes whatever is picked. */
export const PICTURE_ACCEPT = "image/png,image/jpeg,image/gif,image/webp";
/** What a picture reads as in the plain text. */
export const PICTURE_TEXT = "[picture]";

/** The form field that carries an editor's pictures, beside the text's own field. */
export const picturesFieldName = (name: string) => `${name}Pictures`;

/** A picture's type from its first bytes; null for SVG and everything else. */
export function sniffPicture(b: Uint8Array): PictureType | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  // "GIF87a" or "GIF89a".
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return "image/gif";
  // "RIFF"...."WEBPVP8" then " " (lossy), "L" (lossless) or "X" (extended).
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38) && [0x20, 0x4c, 0x58].includes(b[15])) return "image/webp";
  return null;
}

/** Why these files cannot be the pictures of one text, or null when they can. */
export function picturesRefusal(files: { size: number }[]): string | null {
  if (files.length > MAX_PICTURES) return `Paste at most ${MAX_PICTURES} pictures in one message.`;
  if (files.some((f) => f.size > MAX_PICTURE_BYTES)) return "A pasted picture is larger than 5 MB. Attach it as a file instead.";
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_PICTURES_TOTAL_BYTES) return "The pasted pictures are larger than 10 MB together. Attach some of them as files instead.";
  return null;
}

/** The name a pasted picture is kept under. */
export const pictureFileName = (index: number, type: PictureType) => `pasted-picture-${index + 1}.${PICTURE_TYPES[type]}`;

/** Where a stored picture is served from, for whoever may see its record. */
export const pictureSrc = (attachmentId: string) => `/attachments/${attachmentId}?inline=1`;

const ATTACHMENT_ID = /^[a-z0-9]{20,40}$/;
export const isPictureId = (v: unknown): v is string => typeof v === "string" && ATTACHMENT_ID.test(v);

const IMG = /<img\b[^>]*>/g;
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** The indexes of the form's pictures that cleaned HTML points at. */
export function inlineIndexes(cleanHtml: string): number[] {
  const found = new Set<number>();
  for (const tag of cleanHtml.match(IMG) ?? []) {
    const n = attr(tag, "data-inline");
    if (n !== null && /^\d{1,2}$/.test(n)) found.add(Number(n));
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * Cleaned HTML ready to store: a picture posted with the form (data-inline) now names the
 * attachment made for it, and a picture that names an attachment stays only when that attachment
 * is one of the record's own (`own`). Every other picture is taken out.
 */
export function placePictures(cleanHtml: string, made: Record<number, string>, own: Iterable<string> = []): string {
  const allowed = new Set([...own, ...Object.values(made)]);
  return cleanHtml.replace(IMG, (tag) => {
    const alt = attr(tag, "alt");
    const index = attr(tag, "data-inline");
    const named = attr(tag, "data-attachment");
    const id = index !== null ? made[Number(index)] : named;
    if (!id || !isPictureId(id) || !allowed.has(id)) return "";
    return `<img data-attachment="${id}"${alt ? ` alt="${alt}"` : ""} />`;
  });
}

/**
 * Stored HTML for a page: each picture gets the address it is served from. A leftover that names
 * no attachment is dropped. With `editable` (the text opens in the editor) a picture also keeps
 * its pointer, which is what the editor posts back; a page leaves it out, so a picture copied
 * from a page is not mistaken for one of the text it is pasted into.
 */
export function showPictures(cleanHtml: string, options: { editable?: boolean } = {}): string {
  if (!cleanHtml.includes("<img")) return cleanHtml;
  return cleanHtml.replace(IMG, (tag) => {
    const id = attr(tag, "data-attachment");
    if (!isPictureId(id)) return "";
    return `<img src="${pictureSrc(id)}"${options.editable ? ` data-attachment="${id}"` : ""} alt="${attr(tag, "alt") ?? ""}" loading="lazy" />`;
  });
}

/** The attachments stored HTML shows as pictures. */
export function pictureIds(cleanHtml: string): string[] {
  const ids = new Set<string>();
  for (const tag of cleanHtml.match(IMG) ?? []) {
    const id = attr(tag, "data-attachment");
    if (isPictureId(id)) ids.add(id);
  }
  return [...ids];
}