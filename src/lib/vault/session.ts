// Phase 422: who is at the vault. Every vault page and action starts here: the right
// ("passwords"), how far it reaches, and the session the person acts from (the unlock is the
// session's, not the person's).
import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIp } from "@/lib/auth/client-ip";
import { can, hashToken, requirePermission, SESSION_COOKIE } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { scopeWhere, type CredentialScope, type VaultActor } from "./service";

export type VaultAction = "view" | "reveal" | "edit";

export async function requireVault(action: VaultAction) {
  const { user, scope } = await requirePermission("passwords", action);
  const where: CredentialScope | null = scopeWhere(scope, user.siteIds);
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
    siteIds: scope === "ALL" ? null : user.siteIds,
    canReveal: can(user, "passwords", "reveal"),
    canEdit: can(user, "passwords", "edit"),
  };
}