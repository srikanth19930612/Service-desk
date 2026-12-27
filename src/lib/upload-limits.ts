// The limits on files sent with a form, for the server and the browser alike (no Node code here).
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 10;

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

/**
 * Phase 502: what to tell the person when everything a form is about to send (files and pasted
 * pictures) is more than the server takes in one go, or null. next.config.ts lets 26 MB through, the
 * total and room for the text. Which files are allowed is still the server's answer.
 */
export function tooMuchToSend(data: FormData): string | null {
  let total = 0;
  for (const value of data.values()) if (value instanceof File) total += value.size;
  if (total <= MAX_TOTAL_BYTES) return null;
  return `Your files are ${mb(total)} MB together, and ${mb(MAX_TOTAL_BYTES).replace(".0", "")} MB is the most that can be sent at once. Take some out, send this, and add the rest in a reply. Nothing you typed is lost.`;
}
