"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { finishSignIn, homeFor } from "@/lib/auth/sign-in";
import { clientIp, codeHoldMinutes, isThrottled, recordAttempt } from "@/lib/auth/throttle";
import { newTotpSecret } from "@/lib/auth/totp";
import { accountFingerprint, checkCode, checkSetupCode, countWrongCode, heldText, mailCodeMatches, mailRecoveryUsed, openPending, PENDING_COOKIE, pendingCookieOptions, PENDING_PATH, sealPending, stageFor, turnOn } from "@/lib/auth/two-factor";
import { db } from "@/lib/db";

export type CodeState = { error?: string; expired?: boolean; codes?: string[]; next?: string } | undefined;

const EXPIRED: CodeState = { expired: true, error: "This sign-in has expired. Sign in again." };

/**
 * The second step of a password sign-in: the code from the authenticator app (or a recovery
 * code), or, for an account that must use two-factor sign-in and has not set it up, the first
 * code from the app being set up now.
 */
export async function submitCode(_: CodeState, formData: FormData): Promise<CodeState> {
  const jar = await cookies();
  const pending = openPending(jar.get(PENDING_COOKIE)?.value);
  const forget = () => jar.delete({ name: PENDING_COOKIE, path: PENDING_PATH });
  if (!pending) return EXPIRED;
  const user = await db.user.findUnique({ where: { id: pending.u } });
  // The account as it was when the password was accepted: still on, not locked, and the same
  // password and two-factor settings.
  if (!user || !user.isActive || !user.loginEnabled || (user.lockedUntil && user.lockedUntil > new Date()) || accountFingerprint(user) !== pending.fp) {
    forget();
    return EXPIRED;
  }
  const ip = clientIp((await headers()).get("x-forwarded-for"));
  if (await isThrottled("login", ip)) return { error: "Too many failed sign-ins from your network. Wait a few minutes and try again." };
  const typed = String(formData.get("code") ?? "").trim().slice(0, 40);
  const target = pending.next ?? homeFor(user.userType);

  // What to ask is read from the account now, never from the cookie.
  const stage = await stageFor(user);
  if (stage === "verify") {
    if (!typed) return { error: "Enter the code from your app." };
    const check = await checkCode(user.id, typed, ip, "sign-in");
    if (!check.ok) {
      await recordAttempt("login", ip);
      return { error: check.error };
    }
    forget();
    await finishSignIn(user.id, ip, { twoFactor: check.method });
    if (check.method === "recovery") {
      await audit({ actorId: user.id, action: "two_factor.recovery_used", entityType: "User", entityId: user.id, ipAddress: ip, changes: { left: check.left } });
      await mailRecoveryUsed(user.id, check.left);
    }
    redirect(target);
  }
  if (stage === "enrol") {
    // SEC-31: first the code mailed to the account's address, so the password alone does not
    // bind a phone to the account. Wrong ones count with wrong app codes (and are mailed about).
    if (pending.mc && !pending.mailed) {
      if (!typed) return { error: "Enter the code from the email." };
      const held = await codeHoldMinutes(user.id);
      if (held) return { error: heldText(held) };
      if (!mailCodeMatches(pending, typed)) {
        await recordAttempt("login", ip);
        await audit({ actorId: user.id, action: "two_factor.setup_mail_code_failed", entityType: "User", entityId: user.id, ipAddress: ip });
        await countWrongCode(user.id, ip, "sign-in");
        return { error: "That code is not right. Enter the code from the latest email we sent you." };
      }
      // Proved: only now is the app's secret made, and the page shows it.
      jar.set(PENDING_COOKIE, sealPending({ u: pending.u, at: Date.now(), next: pending.next, fp: pending.fp, mailed: true, cand: newTotpSecret() }), pendingCookieOptions());
      await audit({ actorId: user.id, action: "two_factor.setup_mail_code_used", entityType: "User", entityId: user.id, ipAddress: ip });
      redirect("/login/two-factor");
    }
    // A sign-in begun before SEC-31 carries a secret but no mailed code: it cannot set up.
    if (!pending.mailed || !pending.cand) {
      forget();
      return EXPIRED;
    }
    if (!typed) return { error: "Enter the code your app shows." };
    const check = await checkSetupCode(user.id, pending.cand, typed, ip, "sign-in");
    if (!check.ok) {
      await recordAttempt("login", ip);
      return { error: check.error };
    }
    const codes = await turnOn(user.id, pending.cand, check.step, ip);
    forget();
    // Turned on by another submit meanwhile: that one showed the codes.
    if (!codes) return EXPIRED;
    await finishSignIn(user.id, ip, { twoFactor: "enrolled" });
    // Signed in; the recovery codes are shown once before going on.
    return { codes, next: target };
  }
  // Two-factor sign-in was turned off for this account since the password was accepted.
  forget();
  await finishSignIn(user.id, ip);
  redirect(target);
}
