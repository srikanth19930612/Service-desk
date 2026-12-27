"use server";

import { Prisma } from "@/generated/prisma/client";
import { navLayoutFromForm } from "@/lib/nav-tabs";
import { getSetting } from "@/lib/settings";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { hashPassword, PasswordSchema, passwordTooShort, verifyPassword } from "@/lib/auth/password";
import { mailPasswordChanged } from "@/lib/auth/owner-mail";
import { revokeResetLinks } from "@/lib/auth/reset-tokens";
import { hashToken, requireUser, SESSION_COOKIE } from "@/lib/auth/session";
import { clientIp, codeHoldMinutes, waitText } from "@/lib/auth/throttle";
import { countWrongCode } from "@/lib/auth/two-factor";
import { db } from "@/lib/db";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { accentOf, fontSizeOf, themeOf, navStyleOf, navBackgroundOf } from "@/lib/appearance";
import type { FormState } from "@/lib/form";
import { addDelegation, DelegationError, endDelegation } from "@/lib/delegation";
import { addRequestBackup, BackupError, endRequestBackup } from "@/lib/requests/request-backup";
import { addLeaveFor, LeaveError, leaveFields, removeLeave } from "@/lib/leave";
import { fromLocalInput } from "@/lib/local-time";
import { AvailabilityError, setMyAvailability } from "@/lib/availability";
import { isDateTimeFormat, isTimeZone } from "@/lib/date-format";
import { zoneOf } from "@/lib/time";
import { saveAccessibilityForm } from "@/lib/accessibility-store";
import { MAX_AVATAR_BYTES } from "@/lib/avatar";
import { AvatarError, removeAvatar, setAvatar } from "@/lib/avatar-store";

export type ChangePasswordState =
  | { ok?: boolean; error?: string; fieldErrors?: Record<string, string[]> }
  | undefined;

const ChangeSchema = z
  .object({ current: z.string().min(1), password: PasswordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], error: "Passwords do not match." });

export async function changePassword(_: ChangePasswordState, formData: FormData): Promise<ChangePasswordState> {
  const me = await requireUser();
  const parsed = ChangeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const short = await passwordTooShort(parsed.data.password);
  if (short) return { fieldErrors: { password: [short] } };

  const user = await db.user.findUniqueOrThrow({ where: { id: me.id } });
  const ip = clientIp((await headers()).get("x-forwarded-for"));
  // SEC-29: wrong current passwords count with wrong two-factor codes (5 in 15 minutes for the
  // account), so a session left open, or taken, cannot be used to guess the password here.
  const held = await codeHoldMinutes(me.id);
  if (held) {
    await audit({ actorId: me.id, action: "password.change_held_back", entityType: "User", entityId: me.id, ipAddress: ip });
    return { fieldErrors: { current: [`Too many wrong passwords. Wait ${waitText(held)}, then try again.`] } };
  }
  if (!user.passwordHash || !(await verifyPassword(parsed.data.current, user.passwordHash))) {
    await audit({ actorId: me.id, action: "password.change_failed", entityType: "User", entityId: me.id, ipAddress: ip });
    // SEC-30: the owner is mailed when this starts a hold.
    await countWrongCode(me.id, ip, "account");
    return { fieldErrors: { current: ["Current password is incorrect."] } };
  }
  const passwordHash = await hashPassword(parsed.data.password);
  const currentToken = (await cookies()).get(SESSION_COOKIE)?.value;
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: me.id }, data: { passwordHash } });
    // SEC-28: a reset or invite link still open would otherwise set a password over this one.
    await revokeResetLinks(me.id, tx);
    // Keep this session, sign out all others.
    await tx.session.deleteMany({
      where: { userId: me.id, NOT: currentToken ? { tokenHash: hashToken(currentToken) } : undefined },
    });
    await audit({ actorId: me.id, action: "password.changed", entityType: "User", entityId: me.id, ipAddress: ip }, tx);
  });
  // SEC-30: a new password from a session does not lift a hold: whoever has a stolen session and
  // the password could otherwise reset the count and go on guessing codes in My account.
  // SEC-29: the owner hears of every new password, so a change they did not make is noticed.
  await mailPasswordChanged(me.id, "changed in My account");
  return { ok: true };
}

export async function saveAppearance(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  if (!(await getSetting("appearance")).allowPersonal) return { error: "Your organisation sets the appearance for everyone." };
  // An empty choice follows the organisation default.
  const pick = <T,>(key: string, of: (v: unknown) => T) => (formData.get(key) ? of(formData.get(key)) : null);
  await db.user.update({
    where: { id: me.id },
    data: {
      uiTheme: pick("uiTheme", themeOf),
      uiAccent: pick("uiAccent", accentOf),
      uiFontSize: pick("uiFontSize", fontSizeOf),
      // The console's menu: technicians only (the portal has none); others keep what they have.
      ...(me.userType === "TECHNICIAN" ? { uiNav: pick("uiNav", navStyleOf), uiNavBg: pick("uiNavBg", navBackgroundOf) } : {}),
    },
  });
  // The whole app re-renders with the new look.
  revalidatePath("/", "layout");
  return { ok: true, message: "Appearance saved." };
}

/**
 * Phase 359: the person's own accessibility options, written on their own row only. They are needs,
 * not a look, so they do not depend on the organisation letting people choose their appearance.
 */
export async function saveAccessibility(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  await saveAccessibilityForm(me, formData);
  // The whole app re-renders with the options.
  revalidatePath("/", "layout");
  return { ok: true, message: "Accessibility options saved." };
}

/**
 * Phase 360: the person's own profile picture, set or replaced. Written on their own row only (no id
 * is read from the form). The size and the real type are checked from the file itself by setAvatar.
 */
export async function saveMyPicture(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  const file = formData.get("picture");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a picture first." };
  // Refused by its stated size before it is read into memory; setAvatar checks the bytes again.
  if (file.size > MAX_AVATAR_BYTES) return { error: "The picture is larger than 2 MB. Choose a smaller one." };
  try {
    await setAvatar(me.id, new Uint8Array(await file.arrayBuffer()));
  } catch (err) {
    if (err instanceof AvatarError) return { error: err.message };
    throw err;
  }
  await audit({ actorId: me.id, action: "update", entityType: "User", entityId: me.id, changes: { profilePicture: "set" } });
  // The header on every page shows it.
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile picture saved." };
}

/** Phase 360: the person takes their own picture away; their initials show again. */
export async function removeMyPicture(): Promise<FormState> {
  const me = await requireUser();
  if (await removeAvatar(me.id)) await audit({ actorId: me.id, action: "update", entityType: "User", entityId: me.id, changes: { profilePicture: "removed" } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile picture removed." };
}

/** The person's own date and time format; empty goes back to the organisation's. */
export async function saveMyDateTimeFormat(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  const picked = formData.get("dateTimeFormat");
  if (picked && !isDateTimeFormat(picked)) return { error: "Pick a format from the list." };
  await db.user.update({ where: { id: me.id }, data: { dateTimeFormat: picked ? String(picked) : null } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Date and time format saved." };
}

/** The person's own time zone; empty goes back to the organisation's. */
export async function saveMyTimeZone(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  const picked = String(formData.get("timeZone") ?? "").trim();
  if (picked && !isTimeZone(picked)) return { error: "Pick a time zone from the list." };
  await db.user.update({ where: { id: me.id }, data: { timeZone: picked || null } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Time zone saved." };
}

// Approval delegation ---------------------------------------------------------------------

export async function addDelegationAction(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  const email = String(formData.get("delegateEmail") ?? "").trim().toLowerCase();
  const startsAt = fromLocalInput(String(formData.get("startsAt") ?? ""), zoneOf(me));
  const endsAt = fromLocalInput(String(formData.get("endsAt") ?? ""), zoneOf(me));
  const errors: Record<string, string[]> = {};
  if (!email) errors.delegateEmail = ["Enter their email address."];
  if (Number.isNaN(startsAt.getTime())) errors.startsAt = ["Pick a date and time."];
  if (Number.isNaN(endsAt.getTime())) errors.endsAt = ["Pick a date and time."];
  if (Object.keys(errors).length) return { fieldErrors: errors };
  const delegate = await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
  try {
    await addDelegation(me.id, { delegateId: delegate?.id ?? "", startsAt, endsAt, reason: String(formData.get("reason") ?? "").trim().slice(0, 200) || null });
  } catch (err) {
    if (err instanceof DelegationError) return { error: err.message, fieldErrors: err.fieldErrors?.delegateId ? { delegateEmail: err.fieldErrors.delegateId } : err.fieldErrors };
    throw err;
  }
  revalidatePath("/account");
  return { ok: true, message: "Approvals delegated." };
}

/** Phase 259: a technician sets a backup who takes their requests for a period. */
export async function addMyBackupAction(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  if (me.userType !== "TECHNICIAN") return { error: "Only technicians have requests to hand over." };
  const startsAt = fromLocalInput(String(formData.get("startsAt") ?? ""), zoneOf(me));
  const endsAt = fromLocalInput(String(formData.get("endsAt") ?? ""), zoneOf(me));
  const errors: Record<string, string[]> = {};
  if (Number.isNaN(startsAt.getTime())) errors.startsAt = ["Pick a date and time."];
  if (Number.isNaN(endsAt.getTime())) errors.endsAt = ["Pick a date and time."];
  const backupId = String(formData.get("backupId") ?? "");
  if (!backupId) errors.backupId = ["Choose a technician."];
  if (Object.keys(errors).length) return { fieldErrors: errors };
  try {
    const { moved } = await addRequestBackup(me.id, { backupId, startsAt, endsAt, reason: String(formData.get("reason") ?? "").trim().slice(0, 200) || null }, me.id, false);
    revalidatePath("/account");
    return { ok: true, message: moved ? `Backup set. ${moved} open ${moved === 1 ? "request was" : "requests were"} handed over.` : "Backup set." };
  } catch (err) {
    if (err instanceof BackupError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
}

export async function endMyBackupAction(id: string): Promise<FormState> {
  const me = await requireUser();
  try {
    await endRequestBackup(id, me.id, me.id);
  } catch (err) {
    if (err instanceof BackupError) return { error: err.message };
    throw err;
  }
  revalidatePath("/account");
  return { ok: true };
}

export async function endDelegationAction(id: string): Promise<FormState> {
  const me = await requireUser();
  try {
    await endDelegation(me.id, id);
  } catch (err) {
    if (err instanceof DelegationError) return { error: err.message };
    throw err;
  }
  revalidatePath("/account");
  return { ok: true };
}

// Own leave (technicians) ------------------------------------------------------------------

export async function addMyLeave(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  if (me.userType !== "TECHNICIAN") return { error: "Only technicians record leave." };
  const parsed = leaveFields(zoneOf(me)).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  try {
    await addLeaveFor(me.id, parsed.data, me.id);
  } catch (err) {
    if (err instanceof LeaveError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/account");
  return { ok: true, message: "Added. Auto-assign will skip you during that time." };
}

/** The account menu's "Mark me available / unavailable" and "Follow my leave". */
export async function setAvailabilityAction(choice: "available" | "unavailable" | "system"): Promise<void> {
  const me = await requireUser();
  try {
    await setMyAvailability(me.id, choice);
  } catch (err) {
    if (!(err instanceof AvailabilityError)) throw err;
  }
  revalidatePath("/", "layout");
}

export async function removeMyLeave(id: string): Promise<FormState> {
  const me = await requireUser();
  try {
    await removeLeave(id, me.id, me.id);
  } catch (err) {
    if (err instanceof LeaveError) return { error: err.message };
    throw err;
  }
  revalidatePath("/account");
  return { ok: true };
}

// Navigation tabs --------------------------------------------------------------------------

export async function saveMyTabs(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  if (!(await getSetting("appearance")).allowPersonal) return { error: "Your organisation sets the navigation for everyone." };
  await db.user.update({ where: { id: me.id }, data: { navTabs: formData.get("reset") === "1" ? Prisma.DbNull : navLayoutFromForm(formData) } });
  revalidatePath("/", "layout");
  return { ok: true, message: formData.get("reset") === "1" ? "Back to the organisation's tabs." : "Tabs saved." };
}
