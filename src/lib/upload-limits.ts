// The limits on files sent with a form, for the server and the browser alike (no Node code here).
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 10;
/** What the server takes in one go, in MB (next.config.ts lets 26 through): no setting goes beyond it. */
export const HARD_TOTAL_MB = 25;

/** Phase 503: the limits an administrator chose (Setup > Sign-in and file rules). */
export type FileRules = { maxFiles: number; maxFileMb: number; maxTotalMb: number; alsoBlocked: string };
export const STANDARD_FILE_RULES: FileRules = { maxFiles: MAX_FILES, maxFileMb: 10, maxTotalMb: HARD_TOTAL_MB, alsoBlocked: "" };

/** "zip, .RAR iso" as [".zip", ".rar", ".iso"]. Pure. */
export const extensionsOf = (text: string) => [...new Set(text.toLowerCase().split(/[\s,;]+/).filter(Boolean).map((e) => `.${e.replace(/^\.+/, "")}`))];

/** The limits in words, under a file field. */
export const fileRulesText = (r: FileRules) => `Up to ${r.maxFiles} ${r.maxFiles === 1 ? "file" : "files"}, ${Math.min(r.maxFileMb, r.maxTotalMb)} MB each, ${r.maxTotalMb} MB together.`;

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

/**
 * What keeps a form from being sent, told before anything goes: an empty file, or (Phase 502) when everything a form is about to send (files and pasted
 * pictures) is more than the server takes in one go. Null when it may go. next.config.ts lets 26 MB through, the
 * total and room for the text. Which files are allowed is still the server's answer.
 */
export function tooMuchToSend(data: FormData): string | null {
  let total = 0;
  for (const value of data.values()) {
    if (!(value instanceof File)) continue;
    // Phase 507: a file with nothing in it was left out without a word. A box with no file chosen sends one without a name.
    if (!value.size && value.name) return `${value.name} is empty: there is nothing in it to send. Take it out, or choose the right file.`;
    total += value.size;
  }
  if (total <= MAX_TOTAL_BYTES) return null;
  return `Your files are ${mb(total)} MB together, and ${HARD_TOTAL_MB} MB is the most that can be sent at once. Take some out, send this, and add the rest in a reply. Nothing you typed is lost.`;
}