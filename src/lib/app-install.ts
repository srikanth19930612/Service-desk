// Phase 346: the desk as an installable app (a web app manifest, home-screen icons and a service
// worker that shows an offline page). Pure helpers; the routes read the settings and call these.

/** The icon sizes served at /app-icon/<size>: Apple's home-screen icon and the manifest's two. */
export const ICON_SIZES = [180, 192, 512] as const;
export type IconSize = (typeof ICON_SIZES)[number];

/** A requested icon size, or null when it is not one we serve (anything else is a 404). */
export function iconSize(raw: string): IconSize | null {
  return ICON_SIZES.find((s) => String(s) === raw) ?? null;
}

/** The app's name: the portal's title when one is set (Portal settings), else the instance's. */
export function appName(portalTitle: string | null | undefined, instanceName: string): string {
  return (portalTitle ?? "").trim() || instanceName.trim() || "Service Desk";
}

/** The name under the home-screen icon: at most 12 characters, whole words where they fit. */
export function shortName(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean.length <= 12) return clean;
  let out = "";
  for (const word of clean.split(" ")) {
    const next = out ? `${out} ${word}` : word;
    if (next.length > 12) break;
    out = next;
  }
  return out || clean.slice(0, 12);
}

/** The 600 shade of each accent (Setup › Appearance), for the letter icon and the window colour. */
export const ACCENT_HEX = { indigo: "#4f46e5", blue: "#2563eb", teal: "#0d9488", violet: "#7c3aed", rose: "#e11d48" } as const;

/** Logo types the icon renderer can draw; another type (GIF, WebP) falls back to the letter. */
export const iconLogoUsable = (mimeType: string) => mimeType === "image/png" || mimeType === "image/jpeg";

/** The first letter of the name, as on the brand mark. */
export const initialOf = (name: string) => name.trim().charAt(0).toUpperCase() || "S";

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The page the service worker shows for a page load without a connection: no scripts, no other files. */
export function offlineHtml(name: string): string {
  const n = escapeHtml(name);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline · ${n}</title></head><body style="margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#f6f5fb;color:#1f1d2b;display:flex;min-height:100vh;align-items:center;justify-content:center"><main style="max-width:26rem;padding:2rem;text-align:center"><h1 style="font-size:1.375rem;margin:0 0 .5rem">You are offline</h1><p style="color:#6b6880;margin:0 0 1.5rem">${n} needs a connection. Check your network and try again.</p><a href="" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:600;padding:.625rem 1.25rem;border-radius:.625rem">Try again</a></main></body></html>`;
}

/**
 * The service worker. It caches nothing (pages hold people's requests): a page load goes to the
 * network as always, and only when that fails does it answer with the offline page. Requests
 * other than page loads are left to the browser.
 */
export function serviceWorkerSource(name: string): string {
  return `// Service desk service worker (Phase 346): offline page only, no caching.
const OFFLINE = ${JSON.stringify(offlineHtml(name))};
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate" || req.method !== "GET") return;
  event.respondWith(fetch(req).catch(() => new Response(OFFLINE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })));
});
`;
}
