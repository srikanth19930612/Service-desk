"use server";

import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { createSession, destroySession } from "@/lib/auth/session";
import { clientIp, isThrottled, recordAttempt } from "@/lib/auth/throttle";
import { db } from "@/lib/db";
import { safeLocalPath } from "@/lib/safe-redirect";

const LoginSchema = z.object({
  email: z.email({ error: "Enter a valid email address." }).trim().toLowerCase(),
  password: z.string().min(1, { error: "Enter your password." }),
  next: z.string().optional(),
});

export type LoginState = { error?: string; fieldErrors?: Record<string, string[]> } | undefined;

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// Compared against when the email is unknown, so timing does not reveal valid accounts.
let dummyHash: string | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hashSync("not-a-real-password", 12));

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

  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    return { error: "This account is temporarily locked. Try again later." };
  }

  const ok = await bcrypt.compare(password, user?.passwordHash ?? getDummyHash());
  if (!user || !ok || !user.isActive || !user.loginEnabled || !user.passwordHash) {
    await recordAttempt("login", ip);
    if (user) {
      const failed = user.failedLoginCount + 1;
      await db.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failed >= MAX_FAILED ? 0 : failed,
          lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        },
      });
      await audit({ actorId: user.id, action: "login.failed", entityType: "User", entityId: user.id, ipAddress: ip });
    }
    return { error: "Incorrect email or password." };
  }

  await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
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
