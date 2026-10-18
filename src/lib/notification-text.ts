// Turning an outgoing email into an in-app notice. Pure, so it can be unit tested.
import { safeLocalPath } from "@/lib/safe-redirect";

/** Links that must never be copied into the app: they carry one-time secrets. */
const SECRET_PATHS = [/^\/reset-password/, /^\/survey\//];

/**
 * The first link to this site in an email's text, as a path ("/requests/42"), or null. Links
 * to other sites and links carrying one-time secrets are left out.
 */
export function noticeLink(text: string, appUrl: string): string | null {
  const base = appUrl.replace(/\/+$/, "");
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    if (!url.startsWith(`${base}/`) && url !== base) continue;
    const path = safeLocalPath(url.slice(base.length) || "/");
    if (path && !SECRET_PATHS.some((r) => r.test(path))) return path;
  }
  return null;
}

/** A short summary: the email's first paragraph without links, at most 300 characters. */
export function noticeBody(text: string): string | null {
  const first = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim())
    .find(Boolean);
  if (!first) return null;
  return first.length > 300 ? `${first.slice(0, 297)}...` : first;
}
