// Attachment storage on local disk (outside the web root). Files are only served through
// the access-checked download route. Swap this module for object storage if needed.
import { randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertStorable, assertStorableBytes, uploadRefusal } from "@/lib/scan/service";
import { getSetting } from "@/lib/settings";
import { extensionsOf, STANDARD_FILE_RULES, type FileRules } from "@/lib/upload-limits";

export { MAX_FILE_BYTES, MAX_FILES, MAX_TOTAL_BYTES } from "@/lib/upload-limits";

// Executable and script types are refused outright, and so are web pages a browser would run
// once downloaded and opened, and disk images and installers that carry programs (Phase 161,
// SEC-12). Office files with macros stay allowed: many desks need them. SEC-25: SVG and XML files
// run script too when opened from disk, so they are refused like web pages.
export const BLOCKED_EXTENSIONS = new Set([
  ".exe", ".bat", ".cmd", ".com", ".msi", ".scr", ".ps1", ".vbs", ".js", ".jse", ".wsf", ".sh", ".dll", ".jar", ".app", ".hta", ".lnk",
  ".html", ".htm", ".xhtml", ".xht", ".shtml", ".mht", ".mhtml", ".svg", ".svgz", ".xml", ".xsl",
  ".vbe", ".wsh", ".ws", ".psm1", ".psd1", ".ps1xml", ".msp", ".mst", ".pif", ".cpl", ".reg", ".inf", ".scf", ".url", ".gadget", ".chm", ".jnlp", ".xll", ".application",
  ".iso", ".img", ".vhd", ".vhdx", ".msix", ".msixbundle", ".appx", ".appxbundle",
]);

export function storageRoot() {
  return path.resolve(process.env.STORAGE_DIR || "./storage");
}

export type StoredFile = { storageKey: string; fileName: string; mimeType: string; size: number };
/** Phase 420: a file a mail carries; with `cid` it is a picture the mail's HTML shows in place. */
export type MailFile = StoredFile & { cid?: string };

/** Returns an error message when the files break the limits, otherwise null. Phase 503: the limits are a setting. */
export function validateFiles(files: File[], rules: FileRules = STANDARD_FILE_RULES): string | null {
  const real = files.filter((f) => f.size > 0);
  const alsoBlocked = new Set(extensionsOf(rules.alsoBlocked));
  if (real.length > rules.maxFiles) return `Attach at most ${rules.maxFiles} ${rules.maxFiles === 1 ? "file" : "files"}.`;
  let total = 0;
  for (const f of real) {
    if (f.size > rules.maxFileMb * 1024 * 1024) return `${f.name} is larger than ${rules.maxFileMb} MB.`;
    // SEC-25: the type is judged on the name the file is kept and downloaded under, so a trailing dot
    // or space ("a.exe.") or a name cut short at 150 characters cannot hide it.
    const ending = extensionOf(storedName(f.name)).toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ending) || alsoBlocked.has(ending)) return `${f.name}: this file type is not allowed.`;
    total += f.size;
  }
  if (total > rules.maxTotalMb * 1024 * 1024) return `Attachments are larger than ${rules.maxTotalMb} MB in total.`;
  return null;
}

/**
 * Phase 432: the check an upload form makes before it stores anything: the limits above, then the
 * malware scanner when Setup > Malware scan has switched it on. Returns the message for the person,
 * or null. A file that passed here is not sent to the scanner again when it is stored.
 */
export async function checkFiles(files: File[]): Promise<string | null> {
  return validateFiles(files, await getSetting("fileRules")) ?? (await uploadRefusal(files));
}

/**
 * `scan: false` is only for bytes the caller has had scanned in this same call, and for the desk's
 * own bytes (a copy of a file already stored, an export it made). Everything else is scanned.
 */
export type SaveOptions = { scan?: boolean };

/**
 * The name a file is kept and downloaded under: no folders, only plain characters, at most 150 of
 * them, and no trailing dots or spaces (Windows drops those, turning "a.exe." into "a.exe").
 */
export function storedName(name: string): string {
  return (
    path
      .basename(name)
      .replace(/[^\w.\- ()]+/g, "_")
      .slice(0, 150)
      .replace(/[. ]+$/, "") || "file"
  );
}

/** The extension from the last dot, lower-cased; a name such as ".bat" counts as ".bat". */
function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

// SEC-35: names are random, so nothing has one yet; a link put there is refused, not written through.
const NEW_FILE = { flag: "wx" } as const;

/**
 * Writes uploaded files under storage/YYYY/MM/<random>. Call checkFiles first: it gives the person
 * a message. Here a file the malware scanner refuses (Phase 432) throws FileRefusedError, before
 * anything is written.
 */
export async function saveFiles(files: File[], options: SaveOptions = {}): Promise<StoredFile[]> {
  if (options.scan !== false) await assertStorable(files);
  const now = new Date();
  const dir = path.join(String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, "0"));
  await mkdir(path.join(storageRoot(), dir), { recursive: true });
  const stored: StoredFile[] = [];
  for (const f of files.filter((x) => x.size > 0)) {
    const fileName = storedName(f.name);
    const storageKey = path.posix.join(dir.replace(/\\/g, "/"), `${randomBytes(16).toString("hex")}`);
    await writeFile(path.join(storageRoot(), storageKey), Buffer.from(await f.arrayBuffer()), NEW_FILE);
    stored.push({ storageKey, fileName, mimeType: f.type || "application/octet-stream", size: f.size });
  }
  return stored;
}

/** Removes files written for an operation that then failed. */
export async function removeFiles(files: StoredFile[]) {
  await Promise.all(files.map((f) => rm(path.join(storageRoot(), f.storageKey), { force: true })));
}

/** The file's place on disk, refusing keys that would leave the storage folder. */
export function storagePath(storageKey: string) {
  const full = path.resolve(storageRoot(), storageKey);
  if (!full.startsWith(storageRoot() + path.sep)) throw new Error("Invalid storage key");
  return full;
}

/**
 * The place of a stored file that is to be read (SEC-35): a real file that really is where its key
 * says. The app never makes links, so one in the storage folder was put there, perhaps by a changed
 * backup, and could lead to any file the app can read. Throws for a link, and when there is no file.
 */
export async function storedFilePath(storageKey: string) {
  const full = storagePath(storageKey);
  // Both resolved: the storage folder itself may well be a link, or a mounted disk.
  const [root, real] = await Promise.all([realpath(storageRoot()), realpath(full)]);
  if (real !== path.join(root, path.relative(storageRoot(), full)) || !(await lstat(real)).isFile()) throw new Error("Not a stored file");
  return real;
}

export async function readStoredFile(storageKey: string) {
  return readFile(await storedFilePath(storageKey));
}

/** A JSON list of stored files (a schedule's, a mail's), read defensively. */
export function storedFiles(value: unknown): MailFile[] {
  return Array.isArray(value)
    ? (value as MailFile[])
        .filter((f) => f && typeof f.storageKey === "string" && typeof f.fileName === "string")
        // A Content-ID is letters, digits and dots only: anything else is not one of ours.
        .map((f) => (typeof f.cid === "string" && /^[A-Za-z0-9.]{1,80}$/.test(f.cid) ? f : { storageKey: f.storageKey, fileName: f.fileName, mimeType: f.mimeType, size: f.size }))
    : [];
}

/**
 * Files one outgoing mail carries at most. Sent as base64 they grow by about a third, so this
 * keeps a mail under the 25 MB many mail servers accept.
 */
export const MAX_MAIL_ATTACHMENT_BYTES = 18 * 1024 * 1024;

/**
 * Phase 360: writes one file under storage/<folder>/<random>, for files that are no record's
 * attachment and live in a place of their own (profile pictures). The name is made here; nothing of
 * the uploaded file's name is kept. Returns the storage key.
 */
export async function saveBufferIn(folder: string, data: Uint8Array, options: SaveOptions = {}): Promise<string> {
  if (!/^[a-z][a-z0-9-]*$/.test(folder)) throw new Error("Invalid storage folder");
  if (options.scan !== false) await assertStorableBytes(folder, data);
  await mkdir(path.join(storageRoot(), folder), { recursive: true });
  const storageKey = path.posix.join(folder, randomBytes(16).toString("hex"));
  await writeFile(storagePath(storageKey), data, NEW_FILE);
  return storageKey;
}

/** Removes one stored file by its key; a file already gone is no error. */
export async function removeStoredFile(storageKey: string) {
  await rm(storagePath(storageKey), { force: true });
}

export async function saveBuffer(fileName: string, mimeType: string, data: Buffer, options: SaveOptions = {}): Promise<StoredFile> {
  const [stored] = await saveFiles([new File([new Uint8Array(data)], fileName, { type: mimeType })], options);
  return stored;
}
