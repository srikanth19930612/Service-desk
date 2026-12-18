"use server";

// Phase 164: two-factor sign-in in My account: set it up, make new recovery codes, turn it off.
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { verifyPassword } from "@/lib/auth/password";
import { hashToken, requireUser, SESSION_COOKIE } from "@/lib/auth/session";
import { clientIp, codeHoldMinutes } from "@/lib/auth/throttle";
import { newTotpSecret } from "@/lib/auth/totp";
import { checkCode, checkSetupCode, countWrongCode, heldText, openSetup, replaceRecoveryCodes, requiredForUser, sealSetup, SETUP_COOKIE, SETUP_MINUTES, SETUP_PATH, turnOff, turnOn } from "@/lib/auth/two-factor";
import { db } from "@/lib/db";
import { canSealSecrets } from "@/lib/secret-box";

export type TwoFactorState = { error?: string; message?: string; codes?: string[] } | undefined;

const ip = async () => clientIp((await headers()).get("x-forwarded-for"));

export async function startSetup(): Promise<TwoFactorState> {
  const me = await requireUser();
  if (!canSealSecrets()) return { error: "Two-factor sign-in needs SETTINGS_SECRET_KEY in the server configuration. Ask your administrator." };
  const sealed = sealSetup({ u: me.id, at: Date.now(), secret: newTotpSecret() });
  (await cookies()).set(SETUP_COOKIE, sealed, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: SETUP_PATH, maxAge: SETUP_MINUTES * 60 });
  revalidatePath("/account");
  return undefined;
}

export async function cancelSetup(): Promise<TwoFactorState> {
  await requireUser();
  (await cookies()).delete({ name: SETUP_COOKIE, path: SETUP_PATH });
  revalidatePath("/account");
  return undefined;
}

export async function confirmSetup(_: TwoFactorState, formData: FormData): Promise<TwoFactorState> {
  const me = await requireUser();
  const secret = openSetup((await cookies()).get(SETUP_COOKIE)?.value, me.id);
  if (!secret) return { error: "The setup has expired. Start again." };
  const current = await db.user.findUniqueOrThrow({ where: { id: me.id }, select: { totpSecret: true, passwordHash: true } });
  if (current.totpSecret) return { error: "Two-factor sign-in is already on." };
  // The password too, where the account has one: a session left open, or taken, is not enough
  // to bind someone else's phone to the account. (Microsoft-only accounts have none.)
  // Wrong passwords here count with wrong codes, so the form cannot be used to guess one.
  const held = await codeHoldMinutes(me.id);
  if (held) return { error: heldText(held) };
  const address = await ip();
  if (current.passwordHash && !(await verifyPassword(String(formData.get("password") ?? ""), current.passwordHash))) {
    await countWrongCode(me.id, address, "account");
    return { error: "Your current password is not right." };
  }
  const check = await checkSetupCode(me.id, secret, String(formData.get("code") ?? "").slice(0, 40), address, "account");
  if (!check.ok) return { error: check.error };
  const codes = await turnOn(me.id, secret, check.step, address);
  if (!codes) return { error: "Two-factor sign-in is already on." };
  const jar = await cookies();
  jar.delete({ name: SETUP_COOKIE, path: SETUP_PATH });
  // Any other session was started without the code: those are signed out, this one stays.
  const token = jar.get(SESSION_COOKIE)?.value;
  await db.session.deleteMany({ where: { userId: me.id, NOT: token ? { tokenHash: hashToken(token) } : undefined } });
  return { codes, message: "Two-factor sign-in is on. Other sessions were signed out." };
}

export async function newCodes(_: TwoFactorState, formData: FormData): Promise<TwoFactorState> {
  const me = await requireUser();
  const address = await ip();
  const check = await checkCode(me.id, String(formData.get("code") ?? "").slice(0, 40), address, "account");
  if (!check.ok) return { error: check.error };
  return { codes: await replaceRecoveryCodes(me.id, address), message: "New recovery codes made; the old ones no longer work." };
}

export async function turnOffMine(_: TwoFactorState, formData: FormData): Promise<TwoFactorState> {
  const me = await requireUser();
  if (await requiredForUser(me.id, me.userType)) return { error: "Your organisation requires two-factor sign-in for your account, so it cannot be turned off." };
  const address = await ip();
  const check = await checkCode(me.id, String(formData.get("code") ?? "").slice(0, 40), address, "account");
  if (!check.ok) return { error: check.error };
  await turnOff(me.id, { actorId: me.id, ip: address });
  revalidatePath("/account");
  return { message: "Two-factor sign-in is off." };
}
