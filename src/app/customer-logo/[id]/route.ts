import { can, getCurrentUser } from "@/lib/auth/session";
import { customerLookOf, readCustomerLogo } from "@/lib/customers/look";

/**
 * Phase 503: a customer's logo, for that customer's own people and for who sets customers up. Who
 * the desk's customers are is nobody else's business, so everyone else gets the answer an unknown
 * customer gets. Only checked image types were stored; served with that type and never sniffed.
 */
const LOCKED = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" };
const refusal = (status: number, text: string) => new Response(text, { status, headers: { ...LOCKED, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

export async function GET(_: Request, ctx: RouteContext<"/customer-logo/[id]">) {
  const user = await getCurrentUser();
  if (!user) return refusal(401, "Unauthorized");
  const { id } = await ctx.params;
  const own = (await customerLookOf(user.id))?.id === id;
  const logo = own || can(user, "admin.organization", "view") ? await readCustomerLogo(id) : null;
  if (!logo) return refusal(404, "Not found");
  return new Response(new Uint8Array(logo.data), {
    headers: { ...LOCKED, "Content-Type": logo.type, "Content-Length": String(logo.data.length), "Content-Disposition": "inline", "Cache-Control": "private, max-age=86400" },
  });
}