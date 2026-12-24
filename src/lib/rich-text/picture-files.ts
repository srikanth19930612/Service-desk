// Phase 420: the pictures posted with a formatted text, on the server: taken from the form,
// checked by their own bytes, stored as files, and tied to the text once their attachments exist.
// The rules themselves are in ./pictures (pure). Server only.
import { randomBytes } from "node:crypto";
import { refusalOf, scanItems } from "@/lib/scan/service";
import { removeFiles, saveBuffer, type MailFile, type StoredFile } from "@/lib/storage";
import { pictureCid } from "./mail-html";
import { inlineIndexes, pictureFileName, pictureIds, picturesFieldName, picturesRefusal, placePictures, sniffPicture } from "./pictures";
import { htmlToText } from "./sanitize";

/**
 * A picture of the form, stored: `index` is what the text's <img data-inline> points at, and `id`
 * the id its attachment is made with, so the text can name it before the row exists.
 */
export type PostedPicture = { index: number; id: string; file: StoredFile };

/** An attachment id of the usual shape (a letter, then 24 letters and digits), made here. */
const newPictureId = () => `c${randomBytes(12).toString("hex")}`;

const NOT_ARRIVED = "A pasted picture did not arrive. Paste it again.";
const NOT_A_PICTURE = "A pasted picture is not a PNG, JPEG, GIF or WebP picture. Attach it as a file instead.";

/**
 * Takes an editor's pictures out of the form and stores the ones its cleaned HTML points at.
 * Pictures the text no longer shows (pasted, then deleted) are not kept. Returns an error in
 * plain words when one is missing, too large or not a picture; nothing is stored then.
 */
export async function takePictures(formData: FormData, name: string, cleanHtml: string | null | undefined): Promise<{ pictures: PostedPicture[] } | { error: string }> {
  const field = picturesFieldName(name);
  const posted = formData.getAll(field);
  formData.delete(field);
  const used = inlineIndexes(cleanHtml ?? "");
  if (used.length === 0) return { pictures: [] };
  const files = used.map((index) => posted[index]).map((f) => (f instanceof File && f.size > 0 ? f : null));
  if (files.some((f) => !f)) return { error: NOT_ARRIVED };
  const refusal = picturesRefusal(files as File[]);
  if (refusal) return { error: refusal };
  const read = await Promise.all((files as File[]).map(async (f) => Buffer.from(await f.arrayBuffer())));
  const types = read.map((data) => sniffPicture(data));
  if (types.some((t) => !t)) return { error: NOT_A_PICTURE };
  // Phase 432: a picture is a file from outside like any other. Scanned here, once, before any is stored.
  const malware = refusalOf(await scanItems(read.map((data, i) => ({ name: pictureFileName(used[i], types[i]!), data }))));
  if (malware) return { error: malware };
  const pictures: PostedPicture[] = [];
  try {
    for (const [i, index] of used.entries()) pictures.push({ index, id: newPictureId(), file: await saveBuffer(pictureFileName(index, types[i]!), types[i]!, read[i], { scan: false }) });
  } catch (err) {
    await removeFiles(pictures.map((p) => p.file));
    throw err;
  }
  return { pictures };
}

/**
 * The text and HTML to store once the pictures' attachments exist: every picture posted with the
 * form now names its attachment, pictures that name one of the record's own (`own`) stay, and any
 * other is taken out, of the plain text too, so the two stay in step.
 */
export function withPictures(body: string, cleanHtml: string | null, made: Record<number, string>, own: Iterable<string> = []): { body: string; bodyHtml: string | null } {
  if (!cleanHtml || !cleanHtml.includes("<img")) return { body, bodyHtml: cleanHtml };
  const placed = placePictures(cleanHtml, made, own);
  const text = htmlToText(placed);
  return { body: text, bodyHtml: text ? placed : null };
}

/** Which attachment holds each posted picture. */
export const madePictures = (pictures: PostedPicture[]): Record<number, string> => Object.fromEntries(pictures.map((p) => [p.index, p.id]));

/** The posted pictures as rows of the attachment table (the caller adds whose they are). */
export const pictureRows = (pictures: PostedPicture[]) => pictures.map((p) => ({ id: p.id, ...p.file }));

/** The files a mail carries so that its HTML can show the text's pictures in place. */
export function mailPictures(bodyHtml: string | null, pictures: PostedPicture[]): MailFile[] {
  if (!bodyHtml) return [];
  const shown = new Set(pictureIds(bodyHtml));
  return pictures.filter((p) => shown.has(p.id)).map((p) => ({ ...p.file, cid: pictureCid(p.id) }));
}