// Phase 162: which desk account a verified Microsoft sign-in belongs to.
//
// The Entra object ID (oid) is the link: it never changes and is never given to anyone else.
// An account not linked yet is linked once, on its first sign-in, by the tenant's own user name
// (preferred_username, the UPN that only the tenant's administrators set). The token's email
// claim is never used: Microsoft warns it can be wrong and must not decide access.
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { EntraError, type EntraClaims } from "./entra";

export type EntraAccountOptions = { createUsers: boolean };

export async function accountForEntra(claims: EntraClaims, options: EntraAccountOptions): Promise<{ id: string; userType: "TECHNICIAN" | "REQUESTER"; created: boolean; linked: boolean }> {
  const fail = async (code: EntraError["code"], userId: string | null, why: string) => {
    if (userId) await audit({ actorId: userId, action: "login.entra_refused", entityType: "User", entityId: userId, changes: { reason: why } });
    throw new EntraError(code, why);
  };

  const linked = await db.user.findUnique({ where: { entraOid: claims.oid } });
  if (linked) {
    if (!linked.isActive || !linked.loginEnabled) await fail("disabled", linked.id, "Account turned off.");
    return { id: linked.id, userType: linked.userType, created: false, linked: false };
  }

  const username = claims.username && claims.username.includes("@") ? claims.username : null;
  const byName = username ? await db.user.findUnique({ where: { email: username } }) : null;
  if (byName) {
    // Already the account of another Microsoft user: never moved to this one.
    if (byName.entraOid && byName.entraOid !== claims.oid) await fail("linked_elsewhere", byName.id, "Linked to another Microsoft account.");
    if (!byName.isActive || !byName.loginEnabled) await fail("disabled", byName.id, "Account turned off.");
    await db.user.update({ where: { id: byName.id }, data: { entraOid: claims.oid } });
    await audit({ actorId: byName.id, action: "user.entra_linked", entityType: "User", entityId: byName.id, changes: { entraOid: claims.oid } });
    return { id: byName.id, userType: byName.userType, created: false, linked: true };
  }

  if (!options.createUsers || !username) throw new EntraError("no_account", username ? `No account for ${username}.` : "The token names no user name.");
  // Only ever a requester: technicians and their rights are given by an administrator.
  const role = await db.role.findUnique({ where: { name: "Requester" }, select: { id: true } });
  const user = await db.user.create({
    data: {
      email: username,
      name: claims.name || username,
      userType: "REQUESTER",
      entraOid: claims.oid,
      ...(role ? { roles: { create: { roleId: role.id } } } : {}),
    },
  });
  await audit({ actorId: user.id, action: "user.entra_created", entityType: "User", entityId: user.id, changes: { email: username, entraOid: claims.oid } });
  return { id: user.id, userType: "REQUESTER", created: true, linked: true };
}
