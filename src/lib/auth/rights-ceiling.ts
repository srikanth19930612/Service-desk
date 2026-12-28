// Security review 2026-12-12, SEC-33: the "Users" right (Setup: users and roles) let its holder
// give any role, to anyone and to themself, add any permission to a role, and change the email,
// roles or two-factor of a full administrator, so it could take over the whole desk. Now nobody
// gives, takes away or acts beyond the rights they hold themself: a role, or a person, with a
// right the editor lacks (or holds more widely) is out of their reach. A full administrator holds
// every right, so nothing changes for them.
import { db } from "@/lib/db";
import { scopeFor, type Grant } from "@/lib/permissions";
import { changeRequesterRoleId } from "@/lib/portal-changes";
import { LEVEL_ACTIONS } from "@/lib/vault/levels";

const SCOPE_RANK = { OWN: 0, GROUP: 1, SITE: 2, ALL: 3 } as const;

/**
 * The rights in `grants` the editor does not hold, or holds more narrowly. Phase 512: what the editor
 * has by their own access to Passwords does not count. It reaches the sites chosen for it, and is
 * not theirs to hand on through a role or someone's account.
 */
export function beyond(grants: readonly Grant[], editor: Grant[]): Grant[] {
  const byRole = editor.filter((g) => g.by !== "access");
  const missing = new Map<string, Grant>();
  for (const g of grants) {
    const mine = scopeFor(byRole, g.module, g.action);
    if (mine && SCOPE_RANK[mine] >= SCOPE_RANK[g.scope]) continue;
    const key = `${g.module}|${g.action}`;
    const seen = missing.get(key);
    if (!seen || SCOPE_RANK[g.scope] > SCOPE_RANK[seen.scope]) missing.set(key, g);
  }
  return [...missing.values()];
}

/** "admin.settings: manage, requests: delete (all)", the first few, for an error message. */
export function rightsText(grants: Grant[], max = 3) {
  const shown = grants.slice(0, max).map((g) => `${g.module}: ${g.action}${g.scope === "ALL" ? "" : ` (${g.scope.toLowerCase()})`}`);
  return grants.length > max ? `${shown.join(", ")} and ${grants.length - max} more` : shown.join(", ");
}

/**
 * The roles every requester holds, set by the system rather than chosen by whoever edits them
 * (Requester, and Change requester when they may raise changes): never weighed here.
 */
async function fixedRoleIds() {
  const requester = await db.role.findUnique({ where: { name: "Requester" }, select: { id: true } });
  return new Set([...(requester ? [requester.id] : []), await changeRequesterRoleId()]);
}

/** The rights the given roles carry, leaving out the fixed requester roles. */
export async function grantsOfRoles(roleIds: readonly string[]): Promise<Grant[]> {
  const fixed = await fixedRoleIds();
  const ids = roleIds.filter((id) => !fixed.has(id));
  if (!ids.length) return [];
  return db.rolePermission.findMany({ where: { roleId: { in: ids } }, select: { module: true, action: true, scope: true } });
}

/**
 * The rights a person holds now, leaving out the fixed requester roles. Their own access to Passwords
 * (Phase 512) counts as reaching every site, whichever it reaches: whoever could change their email
 * or their phone app could sign in as them and open what they may open.
 */
export async function grantsOfUser(userId: string): Promise<Grant[]> {
  const [held, access] = await Promise.all([db.userRole.findMany({ where: { userId }, select: { roleId: true } }), db.passwordAccess.findUnique({ where: { userId }, select: { level: true } })]);
  const own: Grant[] = access ? LEVEL_ACTIONS[access.level].map((action) => ({ module: "passwords", action, scope: "ALL" })) : [];
  return [...(await grantsOfRoles(held.map((r) => r.roleId))), ...own];
}

/** Null when the editor may change or act on this person; otherwise the answer to show. */
export async function personOutOfReach(userId: string, editor: Grant[]): Promise<string | null> {
  const more = beyond(await grantsOfUser(userId), editor);
  return more.length ? `This person has rights you do not have (${rightsText(more)}), so only someone who holds those rights can change their account.` : null;
}

/** Null when the editor may give these roles; otherwise the answer to show. */
export async function rolesOutOfReach(roleIds: readonly string[], editor: Grant[]): Promise<string | null> {
  const more = beyond(await grantsOfRoles(roleIds), editor);
  return more.length ? `You cannot give rights you do not have yourself (${rightsText(more)}). Pick roles within your own rights.` : null;
}
