"use server";

import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { createSession, destroySession } from "@/lib/auth/session";
import { ACCOUNT_LIMITS, clearAccountFailures, clientIp, isAccountThrottled, isThrottled, recordAccountFailure, recordAttempt } from "@/lib/auth/throttle";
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

  // Held back: the account is locked, or this address failed on it too often. The password is
  // still compared, so the answer takes as long as any other.
  const heldBack = Boolean(user && ((user.lockedUntil && user.lockedUntil > new Date()) || (await isAccountThrottled(user.id, ip))));
  const ok = await bcrypt.compare(password, user?.passwordHash ?? getDummyHash());
  if (!user || heldBack || !ok || !user.isActive || !user.loginEnabled || !user.passwordHash) {
    await recordAttempt("login", ip);
    if (user && !heldBack) {
      const lock = await recordAccountFailure(user.id, ip);
      await db.user.update({
        where: { id: user.id },
        data: { failedLoginCount: { increment: 1 }, ...(lock ? { lockedUntil: new Date(Date.now() + ACCOUNT_LIMITS.minutes * 60_000), failedLoginCount: 0 } : {}) },
      });
      await audit({ actorId: user.id, action: lock ? "login.locked" : "login.failed", entityType: "User", entityId: user.id, ipAddress: ip });
      if (lock) {
        await clearAccountFailures(user.id);
        if (user.isActive) await mailLocked(user);
      }
    } else if (user) {
      await audit({ actorId: user.id, action: "login.held_back", entityType: "User", entityId: user.id, ipAddress: ip });
    }
    return { error: FAILED };
  }

  // Phase 162: with sign-in with Microsoft on, passwords may be kept for administrators only (so
  // Setup stays reachable if Microsoft does not). Said only once the password was right.
  const entra = await getSetting("entraSignIn");
  if (entra.enabled && entra.passwordSignIn === "admins") {
    const context = await loadUserContext(user.id);
    const admin = context?.grants.some((g) => g.module.startsWith("admin.") && g.action === "manage");
    if (!admin) {
      await audit({ actorId: user.id, action: "login.password_refused", entityType: "User", entityId: user.id, ipAddress: ip });
      return { error: "Sign in with Microsoft: passwords are kept for administrators here." };
    }
  }

  await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await clearAccountFailures(user.id);
  await createSession(user.id);
  await audit({ actorId: user.id, action: "login", entityType: "User", entityId: user.id, ipAddress: ip });

  // Only same-site paths: "//host", "/\host" and similar tricks would leave the site.
  const target = safeLocalPath(next);
  redirect(target ?? (user.userType === "TECHNICIAN" ? "/" : "/portal"));
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
