// Phase 422: who is at the vault. Every vault page and action starts here: the right
// ("passwords"), how far it reaches, and the session the person acts from (the unlock is the
// session's, not the person's).
import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIp } from "@/lib/auth/client-ip";
import { hashToken, requirePermission, SESSION_COOKIE } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { mayGiveAccess, vaultReach, type VaultReach } from "./access";
import type { VaultAction } from "./levels";
import { scopeWhere, type CredentialScope, type VaultActor } from "./service";

const within = (reach: VaultReach, siteId: string | null) => reach === "all" || (reach !== null && siteId !== null && reach.includes(siteId));

export async function requireVault(action: VaultAction) {
  const { user } = await requirePermission("passwords", action);
  // Phase 512: what a role gives and what the person was given themself, together.
  const [reach, revealReach, editReach] = await Promise.all([vaultReach(user, action), vaultReach(user, "reveal"), vaultReach(user, "edit")]);
  const where: CredentialScope | null = reach === "all" ? {} : scopeWhere("SITE", reach ?? []);
  if (!where) redirect("/forbidden");
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = token ? await db.session.findUnique({ where: { tokenHash: hashToken(token) }, select: { id: true, userId: true } }) : null;
  if (!session || session.userId !== user.id) redirect("/login");
  const actor: VaultActor = { id: user.id, name: user.name, sessionId: session.id, ip: clientIp((await headers()).get("x-forwarded-for")) };
  return {
    user,
    actor,
    scope: where,
    /** The sites someone limited to their sites may add logins at; null when the right reaches all. */
    siteIds: reach === "all" ? null : (reach ?? []),
    canReveal: revealReach !== null,
    canEdit: editReach !== null,
    /** Whether what they may do reaches a login at this site: someone may see more sites than they may change. */
    mayReveal: (siteId: string | null) => within(revealReach, siteId),
    mayEdit: (siteId: string | null) => within(editReach, siteId),
    canGive: mayGiveAccess(user),
  };
}