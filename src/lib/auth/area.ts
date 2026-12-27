// Security review 2026-12-12, SEC-19: which part of the desk an address belongs to.
//
// The console's layout sends requesters to the portal, but Next.js does not render a layout again
// when a client navigation says it is already on screen: a requester who sent a console page's
// request with crafted router headers got the page without its layout. So the proxy marks every
// request with the area of its address, and requireUser() turns requesters away from console
// addresses on every page and action, not only in the layout.
//
// Everything not listed here is the console (the `(console)` route group). A new top-level folder
// outside the console must be added here, or requesters are sent to the portal from it: the list
// errs on the closed side.

/** The request header the proxy sets; a value the browser sends is always replaced. */
export const AREA_HEADER = "x-sd-area";

/** First path segments outside the technician console. */
const OUTSIDE_CONSOLE = new Set([
  "_next",
  "account",
  "api",
  "app-icon",
  "approvals",
  "attachments",
  "auth",
  "avatars",
  "customer-logo",
  "favicon.ico",
  "fonts",
  "forbidden",
  "forgot-password",
  "instance-logo",
  "login",
  "manifest.webmanifest",
  "portal",
  "print",
  "reset-password",
  "survey",
  "sw.js",
  "wall",
]);

export type Area = "console" | "other";

export function areaOf(pathname: string): Area {
  const first = pathname.split("/")[1] ?? "";
  return OUTSIDE_CONSOLE.has(first) ? "other" : "console";
}
