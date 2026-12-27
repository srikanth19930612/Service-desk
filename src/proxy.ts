import { NextResponse, type NextRequest } from "next/server";
import { AREA_HEADER, areaOf } from "@/lib/auth/area";
import { clientIp, throttleKey } from "@/lib/auth/client-ip";
import { hashToken } from "@/lib/auth/session-token";
import { overLimit } from "@/lib/net/rate-limit";

// Optimistic check only: real session validation happens in getCurrentUser().
// Phase 426: /api/v1 is for other systems, which carry a key and no cookie; every route there
// checks the key itself (lib/api/caller.ts) and never reads the session.
// The app manifest, its icons and the service worker (Phase 346) are fetched by the browser itself,
// without the sign-in cookie; they show only the desk's name and logo, as the sign-in page does.
const PUBLIC_PATHS = ["/login", "/forgot-password", "/reset-password", "/survey", "/instance-logo", "/auth/entra", "/manifest.webmanifest", "/app-icon", "/sw.js", "/.well-known/security.txt", "/privacy-notice", "/api/v1"];

// Phase 360: a profile picture is a file a person uploaded. Its route answers with a stricter policy
// of its own (nothing loads, nothing runs); the pages' policy set here would replace it on the way out.
const OWN_POLICY_PATHS = ["/avatars", "/customer-logo"];

/**
 * Content Security Policy with a fresh nonce per request. Next.js adds the nonce to its own
 * scripts during rendering, and every page renders per request (see the root layout), so no
 * inline script runs without it. Styles allow inline: React style attributes (badge colours,
 * charts) cannot carry a nonce, and style injection is far less dangerous than script.
 */
function contentSecurityPolicy(nonce: string, https: boolean) {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    // Development needs eval for React's error overlays; production never does.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    // The service worker (/sw.js): 'strict-dynamic' above would not cover it.
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const https = (process.env.APP_URL ?? "").startsWith("https://");
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce, https);

  const ownPolicy = OWN_POLICY_PATHS.some((p) => pathname.startsWith(`${p}/`));
  const secure = (response: NextResponse, pagePolicy = true) => {
    if (pagePolicy) response.headers.set("Content-Security-Policy", csp);
    // Only over TLS: HSTS on plain http would lock browsers out of a site without a certificate.
    if (https) response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    return response;
  };

  // SEC-37: a flood from one address stops here, before any page or database work.
  const ip = clientIp(request.headers.get("x-forwarded-for"));
  const token = request.cookies.get("sd_session")?.value;
  const over = overLimit({ address: ip && throttleKey(ip), session: token ? hashToken(token) : null });
  if (over) {
    if (over.first) console.warn(`[web] too many requests: ${token ? "a visitor with a session" : "a visitor"} at ${ip ?? "an unknown address"} is refused for ${over.wait} s`);
    return secure(new NextResponse("Too many requests. Wait a minute and try again.", { status: 429, headers: { "Retry-After": String(over.wait), "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } }));
  }

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!isPublic && !request.cookies.has("sd_session")) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return secure(NextResponse.redirect(url));
  }
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  // SEC-19: the area of this address, read by requireUser(); replaces any value the browser sent.
  headers.set(AREA_HEADER, areaOf(pathname));
  return secure(NextResponse.next({ request: { headers } }), !ownPolicy);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/health).*)"],
};
