import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ENTRA_COOKIE } from "@/lib/auth/entra";
import { beginEntra, entraCookieOptions } from "@/lib/auth/entra-flow";
import { entraConfig } from "@/lib/auth/entra-settings";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

/**
 * Phase 515: "Confirm with Microsoft" in My account starts here, as a plain link like the sign-in
 * button. Someone who signs in with Microsoft proves that it is them by signing in there once more,
 * instead of typing a service desk password they do not use, before a phone app is set up. The
 * callback starts that set-up in the session still signed in in this browser.
 */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  // Only from this site's own pages: another site cannot start it in the person's browser.
  const site = (await headers()).get("sec-fetch-site");
  if (site && site !== "same-origin") redirect("/account?confirm=state#two-factor");
  let config = null;
  try {
    config = await entraConfig();
  } catch {
    config = null;
  }
  if (!config) redirect("/account?confirm=config#two-factor");
  const mine = await db.user.findUnique({ where: { id: me.id }, select: { entraOid: true, totpEnabledAt: true } });
  if (!mine?.entraOid) redirect("/account#microsoft");
  // Already on: there is nothing to set up.
  if (mine.totpEnabledAt) redirect("/account#two-factor");
  const begun = beginEntra(config, { next: null, confirm: { id: me.id, email: me.email } });
  (await cookies()).set(ENTRA_COOKIE, begun.cookie, entraCookieOptions());
  redirect(begun.url);
}
