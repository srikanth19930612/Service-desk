import { securityTxt } from "@/lib/security-contact";

/**
 * Phase 416: where to report a weakness found in this desk (RFC 9116). Public, as the standard
 * asks. There is no page until the server's owner names a contact in SECURITY_CONTACT.
 */
// Written at each request: the contact comes from the server's settings, and the expiry moves.
export const dynamic = "force-dynamic";

export async function GET() {
  const text = securityTxt();
  if (!text) return new Response("Not found", { status: 404 });
  return new Response(text, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=86400" },
  });
}