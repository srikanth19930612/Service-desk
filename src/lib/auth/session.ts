import "server-only";
import { randomBytes } from "node:crypto";
import { clientIp } from "./client-ip";
import { sessionLimits, sessionOver } from "./session-limits";
import { hashToken } from "./session-token";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { setPersonalDateTimeFormat, setPersonalTimeZone } from "@/lib/date-format";
import { scopeFor, type Scope } from "@/lib/permissions";
import { sessionSeen } from "@/lib/net/rate-limit";
import { AREA_HEADER } from "./area";
import { setupAllowedFrom, setupLimited, withoutSetup } from "./setup-address";
import { toCurrentUser, USER_CONTEXT_INCLUDE, type CurrentUser } from "./user-context";

export const SESSION_COOKIE = "sd_session";
// Signed out after 12 h without activity, and at most 7 days after sign-in, unless Setup says otherwise (./session-limits).
const TOUCH_INTERVAL_MS = 1000 * 60 * 5;

export { hashToken };

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const [h, limits] = await Promise.all([headers(), sessionLimits()]);
  const expiresAt = new Date(Date.now() + limits.idleMs);
  await db.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      expiresAt,
      // The address our proxy saw, not the first X-Forwarded-For entry the client wrote (SEC-10).
      ipAddress: clientIp(h.get("x-forwarded-for")),
      userAgent: h.get("user-agent")?.slice(0, 500) ?? null,
    },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    // The cookie lives up to the absolute cap; the DB row enforces the idle timeout.
    maxAge: limits.maxMs / 1000,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.delete(SESSION_COOKIE);
}

export type { CurrentUser };

/** Resolves the signed-in user for this request (memoised per render). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const [session, limits] = await Promise.all([
    db.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: USER_CONTEXT_INCLUDE } },
    }),
    sessionLimits(),
  ]);
  if (!session || sessionOver(session, limits)) return null;
  const { user } = session;
  if (!user.isActive || !user.loginEnabled) return null;

  // SEC-37: from now on the proxy counts this session's requests on their own.
  sessionSeen(session.tokenHash);

  // Slide the idle timeout, writing at most every few minutes.
  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + limits.idleMs) },
    });
  }

  // Dates on this person's pages follow their own format and zone (My account), if they chose them.
  setPersonalDateTimeFormat(user.dateTimeFormat);
  setPersonalTimeZone(user.timeZone);
  const current = toCurrentUser(user);
  // SEC-37: Setup only from the addresses the server's owner lists. Here, so it holds for every page,
  // action and download. Two-factor and Microsoft sign-in rules read the person's full rights
  // (loadUserContext), so being away does not loosen them.
  if (setupLimited() && !setupAllowedFrom(clientIp((await headers()).get("x-forwarded-for")))) return withoutSetup(current);
  return current;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // SEC-19: the console is for technicians on every page and action at a console address, not only
  // where its layout renders (see lib/auth/area.ts). The proxy sets the header on every request.
  if (user.userType !== "TECHNICIAN" && (await headers()).get(AREA_HEADER) === "console") redirect("/portal");
  return user;
}

/**
 * For console actions a requester must never reach (SEC-17, SEC-18). A server action can be posted
 * to any address, a portal one included, so the area check in requireUser() does not cover them.
 */
export async function requireTechnician() {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  return user;
}

/** Ensures the current user holds (module, action); returns the granted scope. */
export async function requirePermission(module: string, action: string): Promise<{
  user: CurrentUser;
  scope: Scope;
}> {
  const user = await requireUser();
  const scope = scopeFor(user.grants, module, action);
  if (!scope) redirect("/forbidden");
  return { user, scope };
}

/** Guard for admin pages and actions, e.g. requireAdmin("admin.organization"). */
export async function requireAdmin(area: string) {
  return (await requirePermission(area, "manage")).user;
}

export function can(user: CurrentUser, module: string, action: string) {
  return scopeFor(user.grants, module, action) !== null;
}
