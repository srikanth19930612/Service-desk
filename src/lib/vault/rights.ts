// Phase 422: the vault's rights on a desk that was running before the vault existed. The seed
// gives a new desk its system roles once; an installed desk never runs it again, so its
// Administrator role would not hold the "passwords" right and the "Password keeper" role would not
// exist. They are added here, when the web server starts WITH a vault key: setting the key is the
// one switch. Without a key nothing is written. Only ever adds; nothing is taken away or changed.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { PASSWORD_KEEPER_ROLE, SYSTEM_ROLES } from "@/lib/permissions";
import { vaultReady } from "./box";

type Tx = Prisma.TransactionClient;
const ADMINISTRATOR = "Administrator";

/** Adds what is missing and says how many rows it added (0 on every start after the first). */
export async function ensureVaultRights(tx: Tx | typeof db = db, ready = vaultReady()): Promise<number> {
  if (!ready) return 0;
  const keeper = SYSTEM_ROLES.find((r) => r.name === PASSWORD_KEEPER_ROLE)!;
  const administrator = SYSTEM_ROLES.find((r) => r.name === ADMINISTRATOR)!;
  let added = 0;
  let role = await tx.role.findUnique({ where: { name: keeper.name }, select: { id: true } });
  if (!role) {
    // skipDuplicates: two servers starting together both get here, and one of them makes it.
    added += (await tx.role.createMany({ data: [{ name: keeper.name, description: keeper.description, isSystem: true }], skipDuplicates: true })).count;
    role = await tx.role.findUniqueOrThrow({ where: { name: keeper.name }, select: { id: true } });
  }
  added += (await tx.rolePermission.createMany({ data: keeper.grants.map((g) => ({ roleId: role.id, module: g.module, action: g.action, scope: g.scope })), skipDuplicates: true })).count;
  // Administrators hold every right, this one too: nobody can give a role whose rights they lack.
  const admin = await tx.role.findUnique({ where: { name: ADMINISTRATOR }, select: { id: true, isSystem: true } });
  if (admin?.isSystem) {
    const grants = administrator.grants.filter((g) => g.module === "passwords");
    added += (await tx.rolePermission.createMany({ data: grants.map((g) => ({ roleId: admin.id, module: g.module, action: g.action, scope: g.scope })), skipDuplicates: true })).count;
  }
  if (added) await audit({ actorType: "system", action: "vault.rights_added", entityType: "Role", entityId: role.id, changes: { rows: added, roles: [keeper.name, ADMINISTRATOR] } }, tx);
  return added;
}