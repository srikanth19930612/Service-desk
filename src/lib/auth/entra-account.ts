// Phase 162: which desk account a verified Microsoft sign-in belongs to.
//
// The Entra object ID (oid) is the link: it never changes and is never given to anyone else.
// An account not linked yet is linked once, on its first sign-in, by the tenant's own user name
// (preferred_username, the UPN that only the tenant's administrators set). The token's email
// claim is never used: Microsoft warns it can be wrong and must not decide access.
// SEC-21: not every account is linked that way; see entra-link-rule.ts. Those that are not link
// from My account (linkEntraToUser), signed in with their password and code.
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { EntraError, type EntraClaims } from "./entra";
import { grantsOf, hasSetupRights, LINKED_MAIL, linksByUserName } from "./entra-link-rule";
import { mailOwner } from "./owner-mail";
import { customerIdForEmail } from "@/lib/customers/service";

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
  const byName = username ? await db.user.findUnique({ where: { email: username }, include: { roles: { select: { role: { select: { permissions: { select: { module: true, action: true, scope: true } } } } } } } }) : null;
  if (byName) {
    // Already the account of another Microsoft user: never moved to this one.
    if (byName.entraOid && byName.entraOid !== claims.oid) await fail("linked_elsewhere", byName.id, "Linked to another Microsoft account.");
    if (!byName.isActive || !byName.loginEnabled) await fail("disabled", byName.id, "Account turned off.");
    // SEC-21: technicians and administrators are not linked by user name alone.
    const { passwordSignIn } = await getSetting("entraSignIn");
    if (!linksByUserName({ userType: byName.userType, admin: hasSetupRights(grantsOf(byName)) }, passwordSignIn)) await fail("link_needed", byName.id, "Not linked by user name: link from My account.");
    // Only while still unlinked: a sign-in at the same moment cannot link it twice.
    const { count } = await db.user.updateMany({ where: { id: byName.id, entraOid: null }, data: { entraOid: claims.oid } });
    if (count !== 1) await fail("linked_elsewhere", byName.id, "Linked to another Microsoft account meanwhile.");
    await audit({ actorId: byName.id, action: "user.entra_linked", entityType: "User", entityId: byName.id, changes: { entraOid: claims.oid, by: "sign-in" } });
    await mailOwner(byName.id, LINKED_MAIL.subject, LINKED_MAIL.paragraphs("the first time you signed in with Microsoft"));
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
      customerId: await customerIdForEmail(db, username),
      ...(role ? { roles: { create: { roleId: role.id } } } : {}),
    },
  });
  await audit({ actorId: user.id, action: "user.entra_created", entityType: "User", entityId: user.id, changes: { email: username, entraOid: claims.oid } });
  return { id: user.id, userType: "REQUESTER", created: true, linked: true };
}

/**
 * SEC-21: links the Microsoft user who just signed in to the desk account that started the link
 * from My account (signed in with its password and code). Any account may link itself this way.
 */
export async function linkEntraToUser(claims: EntraClaims, userId: string): Promise<{ id: string; userType: "TECHNICIAN" | "REQUESTER"; created: boolean; linked: boolean }> {
  const fail = async (code: EntraError["code"], why: string) => {
    await audit({ actorId: userId, action: "user.entra_link_refused", entityType: "User", entityId: userId, changes: { reason: why } });
    throw new EntraError(code, why);
  };
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive || !user.loginEnabled) return fail("disabled", "Account turned off.");
  if (user.entraOid === claims.oid) return { id: user.id, userType: user.userType, created: false, linked: false };
  if (user.entraOid) return fail("linked_elsewhere", "Already linked to another Microsoft account.");
  const other = await db.user.findUnique({ where: { entraOid: claims.oid }, select: { id: true } });
  if (other) return fail("oid_taken", "That Microsoft account is linked to another desk account.");
  const { count } = await db.user.updateMany({ where: { id: userId, entraOid: null }, data: { entraOid: claims.oid } });
  if (count !== 1) return fail("linked_elsewhere", "Linked meanwhile.");
  await audit({ actorId: userId, action: "user.entra_linked", entityType: "User", entityId: userId, changes: { entraOid: claims.oid, by: "account" } });
  await mailOwner(userId, LINKED_MAIL.subject, LINKED_MAIL.paragraphs("from My account"));
  return { id: user.id, userType: user.userType, created: false, linked: true };
}
