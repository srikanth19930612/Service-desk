"use server";

import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { destroySession } from "@/lib/auth/session";
import { hasSetupRights } from "@/lib/auth/setup-rights";
import { finishSignIn, homeFor } from "@/lib/auth/sign-in";
import { ACCOUNT_LIMITS, clearAccountFailures, clientIp, isAccountThrottled, isThrottled, recordAccountFailure, recordAttempt } from "@/lib/auth/throttle";
import { accountFingerprint, mailSetupCode, PENDING_COOKIE, pendingCookieOptions, SETUP_MAIL_LIMIT, sealPending, stageFor } from "@/lib/auth/two-factor";
import { outgoingConfig } from "@/lib/mail/config";
import { canSealSecrets } from "@/lib/secret-box";
import { db } from "@/lib/db";
import { loadUserContext } from "@/lib/auth/user-context";
import { enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { safeLocalPath } from "@/lib/safe-redirect";

const LoginSchema = z.object({
  email: z.email({ error: "Enter a valid email address." }).trim().toLowerCase(),
  password: z.string().min(1, { error: "Enter your password." }),
  next: z.string().optional(),
});

export type LoginState = { error?: string; fieldErrors?: Record<string, string[]> } | undefined;

/**
 * Every failed sign-in gets this one answer, whether the address is unknown, the password wrong
 * or sign-in held back after failures, so the page never tells which accounts exist (SEC-08).
 */
const FAILED = `Incorrect email or password. After several failed attempts, sign-in is held back for ${ACCOUNT_LIMITS.minutes} minutes.`;

/**
 * SEC-26: while passwords are kept for administrators, every failed sign-in gets this one answer,
 * including the right password of someone who must use Microsoft. It depends only on the setting,
 * never on the account, so it confirms neither the account nor the password.
 */
const FAILED_ADMINS_ONLY = `${FAILED} Passwords are kept for administrators here: everyone else signs in with Microsoft.`;

// Compared against when the email is unknown, so timing does not reveal valid accounts.
let dummyHash: string | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hashSync("not-a-real-password", 12));

/** Tells the owner their account was locked after many failed sign-ins from anywhere. */
async function mailLocked(user: { id: string; email: string; name: string }) {
  const lines = [
    `Hello ${user.name},`,
    `There were ${ACCOUNT_LIMITS.perAccount} failed sign-ins to your Service Desk account in ${ACCOUNT_LIMITS.minutes} minutes, so it is locked for ${ACCOUNT_LIMITS.minutes} minutes.`,
    "If this was not you, someone may be guessing your password: tell your administrator. You can also choose a new password with \"Forgot password\" on the sign-in page.",
  ];
  await enqueueEmail({ to: [user.email], subject: "Your Service Desk account was locked", text: lines.join("\n\n"), html: renderEmailHtml("Your account was locked", lines), entityType: "User", entityId: user.id });
}

export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = LoginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const { email, password, next } = parsed.data;
  const user = await db.user.findUnique({ where: { email } });
  const ip = clientIp((await headers()).get("x-forwarded-for"));
  if (await isThrottled("login", ip)) {
    return { error: "Too many failed sign-ins from your network. Wait a few minutes and try again." };
  }

  // Phase 162: with sign-in with Microsoft on, passwords may be kept for administrators only (so
  // Setup stays reachable if Microsoft does not).
  const entra = await getSetting("entraSignIn");
  const adminsOnly = entra.enabled && entra.passwordSignIn === "admins";

  // Held back: the account is locked, or this address failed on it too often. The password is
  // still compared, so the answer takes as long as any other.
  const heldBack = Boolean(user && ((user.lockedUntil && user.lockedUntil > new Date()) || (await isAccountThrottled(user.id, ip))));
  const ok = await bcrypt.compare(password, user?.passwordHash ?? getDummyHash());
  // SEC-26: someone who must use Microsoft is refused like any wrong password: the same answer,
  // the same count towards the lock. Looked up for every known account, whatever the password, so
  // neither the answer nor the time tells a right password from a wrong one.
  const refused = Boolean(user && adminsOnly && !hasSetupRights((await loadUserContext(user.id))?.grants ?? []));
  if (!user || heldBack || !ok || refused || !user.isActive || !user.loginEnabled || !user.passwordHash) {
    await recordAttempt("login", ip);
    if (user && !heldBack) {
      const lock = await recordAccountFailure(user.id, ip);
      await db.user.update({
        where: { id: user.id },
        data: { failedLoginCount: { increment: 1 }, ...(lock ? { lockedUntil: new Date(Date.now() + ACCOUNT_LIMITS.minutes * 60_000), failedLoginCount: 0 } : {}) },
      });
      // The audit log, which only administrators read, still says when the password was right.
      await audit({ actorId: user.id, action: lock ? "login.locked" : ok && refused ? "login.password_refused" : "login.failed", entityType: "User", entityId: user.id, ipAddress: ip });
      if (lock) {
        await clearAccountFailures(user.id);
        if (user.isActive) await mailLocked(user);
      }
    } else if (user) {
      await audit({ actorId: user.id, action: "login.held_back", entityType: "User", entityId: user.id, ipAddress: ip });
    }
    return { error: adminsOnly ? FAILED_ADMINS_ONLY : FAILED };
  }

  // Only same-site paths: "//host", "/\host" and similar tricks would leave the site.
  const target = safeLocalPath(next);

  // Phase 164: the right password, but the account uses two-factor sign-in (or must): not signed
  // in yet. A sealed cookie, sent only to the sign-in pages, holds the sign-in for 10 minutes.
  const stage = await stageFor(user);
  // SEC-31: setting the app up needs a code mailed to the account's address as well as the
  // password, so without outgoing mail it cannot be offered. Setup > Two-factor says so.
  const unavailable = stage === "enrol" ? (!canSealSecrets() ? "no SETTINGS_SECRET_KEY" : !(await outgoingConfig()) ? "no outgoing mail" : null) : null;
  if (unavailable) {
    // Without the server's key no secret can be kept, and without mail the owner cannot be told
    // apart from someone who has the password. Let the person in rather than lock everyone out
    // (or let whoever has the password bind their own phone), and say so.
    await audit({ actorId: user.id, action: "login.two_factor_unavailable", entityType: "User", entityId: user.id, ipAddress: ip, changes: { reason: unavailable } });
  } else if (stage !== "none") {
    let mc: string | undefined;
    if (stage === "enrol") {
      mc = (await mailSetupCode(user.id)) ?? undefined;
      if (!mc) {
        await audit({ actorId: user.id, action: "login.setup_mail_held_back", entityType: "User", entityId: user.id, ipAddress: ip });
        return { error: `Setup codes were mailed to you ${SETUP_MAIL_LIMIT.max} times in the last ${SETUP_MAIL_LIMIT.minutes} minutes. Enter the latest one on the page that asked for it, or wait ${SETUP_MAIL_LIMIT.minutes} minutes and sign in again.` };
      }
    }
    await db.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    await clearAccountFailures(user.id);
    (await cookies()).set(PENDING_COOKIE, sealPending({ u: user.id, at: Date.now(), next: target, fp: accountFingerprint(user), ...(mc ? { mc } : {}) }), pendingCookieOptions());
    await audit({ actorId: user.id, action: "login.code_asked", entityType: "User", entityId: user.id, ipAddress: ip, changes: { stage } });
    redirect("/login/two-factor");
  }

  await finishSignIn(user.id, ip);
  redirect(target ?? homeFor(user.userType));
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
