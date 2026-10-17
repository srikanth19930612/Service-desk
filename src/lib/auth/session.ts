import "server-only";
import { randomBytes } from "node:crypto";
import { hashToken } from "./session-token";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { scopeFor, type Grant, type Scope } from "@/lib/permissions";

export const SESSION_COOKIE = "sd_session";
const IDLE_TIMEOUT_MS = 1000 * 60 * 60 * 12; // signed out after 12 h without activity
const ABSOLUTE_MAX_MS = 1000 * 60 * 60 * 24 * 7; // and at most 7 days after sign-in
const TOUCH_INTERVAL_MS = 1000 * 60 * 5;

export { hashToken };

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const h = await headers();
  const expiresAt = new Date(Date.now() + IDLE_TIMEOUT_MS);
  await db.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      expiresAt,
      ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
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
    maxAge: ABSOLUTE_MAX_MS / 1000,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.delete(SESSION_COOKIE);
}

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  userType: "REQUESTER" | "TECHNICIAN";
  siteId: string | null;
  grants: Grant[];
  groupIds: string[];
  /** Sites the user works in: their own site plus any site-restricted role assignments. */
  siteIds: string[];
};

/** Resolves the signed-in user for this request (memoised per render). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: {
        include: {
          roles: { include: { role: { include: { permissions: true } } } },
          technicianGroups: { select: { groupId: true } },
        },
      },
    },
  });
  if (!session) return null;
  if (session.expiresAt < new Date() || Date.now() - session.createdAt.getTime() > ABSOLUTE_MAX_MS) {
    return null;
  }
  const { user } = session;
  if (!user.isActive || !user.loginEnabled) return null;

  // Slide the idle timeout, writing at most every few minutes.
  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + IDLE_TIMEOUT_MS) },
    });
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    userType: user.userType,
    siteId: user.siteId,
    grants: user.roles.flatMap((ur) =>
      ur.role.permissions.map((p) => ({ module: p.module, action: p.action, scope: p.scope })),
    ),
    groupIds: user.technicianGroups.map((g) => g.groupId),
    siteIds: [...new Set([user.siteId, ...user.roles.map((r) => r.siteId)].filter((x): x is string => Boolean(x)))],
  };
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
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
