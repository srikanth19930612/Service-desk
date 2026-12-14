import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { ENTRA_COOKIE } from "@/lib/auth/entra";
import { beginEntra, entraCookieOptions } from "@/lib/auth/entra-flow";
import { entraConfig } from "@/lib/auth/entra-settings";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

/**
 * SEC-21: "Link my Microsoft account" in My account starts here, as a plain link like the sign-in
 * button. Technician and administrator accounts are not linked by user name at sign-in
 * (entra-link-rule.ts): their owners link them here, signed in with password and code. The
 * callback links the Microsoft user to the account still signed in in this browser.
 */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  // Only from this site's own pages: another site cannot start a link in the person's browser.
  const site = (await headers()).get("sec-fetch-site");
  if (site && site !== "same-origin") redirect("/account?microsoft=state#microsoft");
  let config = null;
  try {
    config = await entraConfig();
  } catch {
    config = null;
  }
  if (!config) redirect("/account?microsoft=config#microsoft");
  const mine = await db.user.findUnique({ where: { id: me.id }, select: { entraOid: true } });
  if (mine?.entraOid) redirect("/account?microsoft=linked#microsoft");
  const begun = beginEntra(config, { next: null, link: me.id });
  (await cookies()).set(ENTRA_COOKIE, begun.cookie, entraCookieOptions());
  await audit({ actorId: me.id, action: "user.entra_link_started", entityType: "User", entityId: me.id });
  redirect(begun.url);
}
