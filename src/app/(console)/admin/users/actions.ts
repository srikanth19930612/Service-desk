"use server";

import { applyRecordFields, readRecordFieldInput } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { removeAvatar } from "@/lib/avatar-store";
import { sendPasswordLink } from "@/lib/auth/reset";
import { personOutOfReach, rolesOutOfReach } from "@/lib/auth/rights-ceiling";
import { requireAdmin } from "@/lib/auth/session";
import { clientIp } from "@/lib/auth/throttle";
import { turnOff } from "@/lib/auth/two-factor";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { removedKept, saveUserGroups } from "@/lib/group-members";
import { changeRequesterRoleId } from "@/lib/portal-changes";
import { REQUEST_VIEW_SCOPE_KEYS, viewScopeToStore } from "@/lib/portal-view-scope";
import { moveApprovals, MoveApprovalsError, type MoveResult } from "@/lib/users/move-approvals";
import { changeToRequester, ToRequesterError, type ToRequesterResult } from "@/lib/users/to-requester";
import { dbErrorToState, parseForm, zCheckbox, zIdList, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";
import { customerIdForEmail } from "@/lib/customers/service";

const UserSchema = z.object({
  name: zText(),
  email: z.email({ error: "Enter a valid email address." }).trim().toLowerCase(),
  userType: z.enum(["REQUESTER", "TECHNICIAN"]),
  phone: zOptionalText(50),
  mobile: zOptionalText(50),
  jobTitle: zOptionalText(100),
  employeeId: zOptionalText(50),
  firstName: zOptionalText(100),
  lastName: zOptionalText(100),
  description: zOptionalText(2000),
  // Phase 480: office and address, which a sync from Microsoft fills in too.
  officeLocation: zOptionalText(200),
  company: zOptionalText(200),
  streetAddress: zOptionalText(500),
  city: zOptionalText(100),
  state: zOptionalText(100),
  postalCode: zOptionalText(40),
  country: zOptionalText(100),
  otherEmail: z
    .union([z.literal(""), z.email({ error: "Enter a valid email address." })])
    .optional()
    .transform((v) => (v ? v.trim().toLowerCase() : null)),
  /** Technicians: the address their carrier turns into a text message. */
  smsEmail: z
    .union([z.literal(""), z.email({ error: "Enter a valid email address." })])
    .optional()
    .transform((v) => (v ? v.trim().toLowerCase() : null)),
  isVip: zCheckbox,
  /** Requesters: may read their direct reports' requests too. */
  seesReporteeRequests: zCheckbox,
  /** Phase 357, requesters: the requests besides their own they may read in the portal; empty: the portal setting decides. */
  requestViewScope: z
    .union([z.literal(""), z.enum(REQUEST_VIEW_SCOPE_KEYS, { error: "Pick one of the choices." })])
    .optional()
    .transform((v) => v || null),
  /** Phase 364, requesters: may raise changes in the portal (they hold the "Change requester" role). */
  raisesChanges: zCheckbox,
  siteId: zOptionalId,
  customerId: zOptionalId,
  departmentId: zOptionalId,
  reportingToId: zOptionalId,
  isActive: zCheckbox,
  loginEnabled: zCheckbox,
  roleIds: zIdList,
  groupIds: zIdList,
  sendInvite: zCheckbox,
  costPerHour: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v || !v.trim()) return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
        ctx.addIssue({ code: "custom", message: "Enter an amount (0 or more)." });
        return z.NEVER;
      }
      return n.toFixed(2);
    }),
  /** Purchase orders: "LIMITED" with the amount, otherwise unlimited (the reference's Approval Limit). */
  poApprovalLimitKind: z.enum(["UNLIMITED", "LIMITED"]).optional(),
  poApprovalLimit: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v || !v.trim()) return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 9_999_999_999) {
        ctx.addIssue({ code: "custom", message: "Enter an amount (0 or more)." });
        return z.NEVER;
      }
      return n.toFixed(2);
    }),
});

class UserFieldError extends Error {
  constructor(public fieldErrors: Record<string, string[]>) {
    super("Check the highlighted fields.");
  }
}

export async function saveUser(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const parsed = parseForm(UserSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { roleIds, groupIds, sendInvite, poApprovalLimitKind, poApprovalLimit, raisesChanges, ...rest } = parsed.data;
  if (poApprovalLimitKind === "LIMITED" && poApprovalLimit === null) return { fieldErrors: { poApprovalLimit: ["Enter the order total they may approve up to."] } };
  // Only technicians approve orders; for others the limit is cleared. Only requesters have a view
  // scope of their own (Phase 357); a technician follows the portal setting, so theirs is cleared.
  const data = {
    ...rest,
    poApprovalLimit: rest.userType === "TECHNICIAN" && poApprovalLimitKind === "LIMITED" ? poApprovalLimit : null,
    requestViewScope: viewScopeToStore(rest.userType, rest.requestViewScope),
    // Phase 421: only requesters belong to a customer. A new one without a pick gets their mail
    // domain's; a form that does not carry the field leaves the person's customer as it is.
    customerId: rest.userType !== "REQUESTER" ? null : (rest.customerId ?? (id ? (formData.has("customerId") ? null : undefined) : await customerIdForEmail(db, rest.email))),
  };
  if (id && data.reportingToId === id) return { fieldErrors: { reportingToId: ["A user cannot report to themselves."] } };
  if (id === admin.id && (!data.isActive || !data.loginEnabled)) {
    return { error: "You cannot deactivate your own account." };
  }
  // SEC-33: nobody changes the account of someone with rights they lack (their email, roles or
  // sign-in, which would hand over that person's rights).
  if (id) {
    const outOfReach = await personOutOfReach(id, admin.grants);
    if (outOfReach) return { error: outOfReach };
  }
  // Phase 252: an anonymized person's details stay erased.
  if (id && (await db.user.findUnique({ where: { id }, select: { anonymizedAt: true } }))?.anonymizedAt) {
    return { error: "This person was anonymized: their details can no longer be changed." };
  }

  // A new technician whose email is already a requester's (for example someone synced from
  // Microsoft): point to making that person a technician instead of a bare "already in use".
  if (!id && data.userType === "TECHNICIAN") {
    const existing = await db.user.findUnique({ where: { email: data.email }, select: { userType: true } });
    if (existing?.userType === "REQUESTER") {
      return { fieldErrors: { email: ["This person is already in the desk as a requester. Use Technicians > Add from existing people to make them a technician."] } };
    }
  }

  // Requesters always get the Requester role; technicians get what the admin picked. Phase 364: a
  // requester ticked "May raise changes in the portal" holds the Change requester role beside it,
  // and no other role ever: whatever role ids a requester's form carries are not read.
  const requesterRole = await db.role.findUnique({ where: { name: "Requester" } });
  const roles =
    data.userType === "REQUESTER" ? [...(requesterRole ? [requesterRole.id] : []), ...(raisesChanges ? [await changeRequesterRoleId()] : [])] : roleIds;
  if (data.userType === "TECHNICIAN" && roles.length === 0) return { fieldErrors: { roleIds: ["Pick at least one role."] } };
  // SEC-33: and nobody gives rights they do not hold themself.
  const tooMuch = await rolesOutOfReach(roles, admin.grants);
  if (tooMuch) return { fieldErrors: { roleIds: [tooMuch] } };

  let savedId: string;
  try {
    savedId = await db.$transaction(async (tx) => {
      const current = id ? await tx.user.findUnique({ where: { id }, select: { customFields: true } }) : null;
      const cf = await applyRecordFields(tx, "USER", readRecordFieldInput(formData), current?.customFields ?? {});
      if (cf?.errors) throw new UserFieldError(cf.errors);
      const withFields = { ...data, ...(cf ? { customFields: cf.values } : {}) };
      const user = id ? await tx.user.update({ where: { id }, data: withFields }) : await tx.user.create({ data: withFields });
      await tx.userRole.deleteMany({ where: { userId: user.id } });
      await tx.userRole.createMany({ data: roles.map((roleId) => ({ userId: user.id, roleId })) });
      // A technician's groups: the active ones ticked, and (Phase 279) memberships of groups the form
      // does not list (inactive ones) kept, unless (Phase 311) ticked Remove. A requester belongs to no group.
      if (data.userType === "TECHNICIAN") await saveUserGroups(tx, user.id, groupIds, removedKept(formData));
      else {
        await tx.technicianGroupMember.deleteMany({ where: { userId: user.id } });
        // Phase 512: nor keeps a way into Passwords that would be back the day they are a technician again.
        await tx.passwordAccess.deleteMany({ where: { userId: user.id } });
      }
      if (!data.isActive || !data.loginEnabled) await tx.session.deleteMany({ where: { userId: user.id } });
      if (!id && sendInvite && data.loginEnabled) await sendPasswordLink(user, "invite", tx);
      await audit(
        { actorId: admin.id, action: id ? "update" : "create", entityType: "User", entityId: user.id, changes: { ...data, roles, groupIds, ...(data.userType === "REQUESTER" ? { raisesChanges } : {}) } },
        tx,
      );
      return user.id;
    });
  } catch (err) {
    if (err instanceof UserFieldError) return { error: "Check the highlighted fields.", fieldErrors: err.fieldErrors };
    return dbErrorToState(err, "email");
  }
  revalidatePath("/admin/users");
  redirect(`/admin/users?type=${data.userType}&saved=${savedId}`);
}

/**
 * Phase 301: the reference's "change to requester": open requests, problems and changes become
 * unassigned, closed ones stay theirs. The page then says how many were unassigned.
 */
export async function changeToRequesterAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const outOfReach = await personOutOfReach(id, admin.grants);
  if (outOfReach) return { error: outOfReach };
  let result: ToRequesterResult;
  try {
    result = await changeToRequester(id, { id: admin.id, name: admin.name });
  } catch (err) {
    if (err instanceof ToRequesterError) return { error: err.message };
    throw err;
  }
  revalidatePath("/admin/users");
  redirect(`/admin/users/${id}?changed=requester&requests=${result.requests}&problems=${result.problems}&changes=${result.changes}&releases=${result.releases}&tasks=${result.tasks}&ptasks=${result.projectTasks}&milestones=${result.milestones}&projects=${result.projects}`);
}

/**
 * Phase 360: an administrator takes a person's profile picture away (moderation). The file leaves
 * storage and their initials show again; the person can upload another. Nobody but the person
 * themself sets a picture.
 */
export async function removeUserPicture(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  if (!(await removeAvatar(id))) return { error: "This person has no profile picture." };
  await audit({ actorId: admin.id, action: "update", entityType: "User", entityId: id, changes: { profilePicture: "removed" } });
  // Their picture shows in headers and comment threads everywhere.
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile picture removed." };
}

export async function sendInvite(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const outOfReach = await personOutOfReach(id, admin.grants);
  if (outOfReach) return { error: outOfReach };
  const user = await db.user.findUniqueOrThrow({ where: { id } });
  if (!user.isActive || !user.loginEnabled) return { error: "Enable login for this user first." };
  await db.$transaction(async (tx) => {
    await sendPasswordLink(user, user.passwordHash ? "reset" : "invite", tx);
    await audit({ actorId: admin.id, action: "password.link_sent", entityType: "User", entityId: id }, tx);
  });
  return { ok: true, message: "Email queued." };
}

/**
 * Phase 164: turns two-factor sign-in off for someone who lost their phone and recovery codes.
 * They are signed out everywhere and told by mail; if a rule requires it, they set it up again
 * at their next sign-in.
 */
export async function resetTwoFactor(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  // SEC-33: resetting someone's two-factor weakens their sign-in: only within the editor's rights.
  const outOfReach = await personOutOfReach(id, admin.grants);
  if (outOfReach) return { error: outOfReach };
  const user = await db.user.findUniqueOrThrow({ where: { id }, select: { totpSecret: true } });
  if (!user.totpSecret) return { error: "Two-factor sign-in is not on for this user." };
  await turnOff(id, { actorId: admin.id, ip: clientIp((await headers()).get("x-forwarded-for")) });
  revalidatePath(`/admin/users/${id}`);
  return { ok: true, message: "Two-factor sign-in was reset, and the user was signed out." };
}

/** Phase 443: gives what waits on the approval of someone who has left to another person. */
export async function moveApprovalsAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const outOfReach = await personOutOfReach(id, admin.grants);
  if (outOfReach) return { error: outOfReach };
  let result: MoveResult;
  try {
    result = await moveApprovals(id, String(formData.get("approverEmail") ?? ""), { id: admin.id, name: admin.name });
  } catch (err) {
    if (err instanceof MoveApprovalsError) return err.fieldErrors ? { fieldErrors: err.fieldErrors } : { error: err.message };
    throw err;
  }
  revalidatePath("/", "layout");
  const { to, moved, returned, left } = result;
  const parts = [
    moved ? `${moved} moved to ${to}.` : null,
    returned ? `${returned} given back to the approver who had delegated ${returned === 1 ? "it" : "them"}.` : null,
    left.length ? `Still with them: ${left.slice(0, 10).map((l) => `${l.name} (${l.why})`).join(", ")}${left.length > 10 ? ` and ${left.length - 10} more` : ""}.` : null,
  ].filter(Boolean);
  const message = parts.join(" ") || "Nothing was waiting on their approval any more.";
  return moved || returned || !left.length ? { ok: true, message } : { error: message };
}
