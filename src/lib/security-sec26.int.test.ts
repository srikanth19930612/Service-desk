// Security review 2026-12-12, SEC-26: with sign-in with Microsoft on and passwords kept for
// administrators only, someone who must use Microsoft and typed the RIGHT password was told
// "Sign in with Microsoft", while a wrong password got the usual failure. That confirmed stolen
// passwords. Now every failed sign-in gets one answer that depends only on the setting, and a
// refused right password counts towards the lock like a wrong one. The audit log still says which.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { login } from "@/app/login/actions";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.26" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@sec26.int.test";
const IP = "198.51.100.26";
const PASSWORD = "Right-pass-SEC26";
const ids = { admin: "", tech: "" };
const envBefore = process.env.TRUSTED_PROXY_COUNT;
let settingsBefore: Awaited<ReturnType<typeof getSetting<"entraSignIn">>>;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.authAttempt.deleteMany({ where: { OR: [{ ip: IP }, ...uids.map((id) => ({ ip: { startsWith: `${id}|` } }))] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: uids } }, { entityId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: uids } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: "SEC26 Setup" } });
}

const form = (email: string, password: string) => {
  const f = new FormData();
  f.set("email", email);
  f.set("password", password);
  return f;
};
const answer = async (email: string, password: string) => (await login(undefined, form(email, password)))?.error;
const setPasswords = async (passwordSignIn: "everyone" | "admins") => saveSetting("entraSignIn", { ...settingsBefore, enabled: true, passwordSignIn });
const audits = (userId: string, action: string) => db.auditLog.count({ where: { entityId: userId, action } });

beforeAll(async () => {
  await cleanup();
  // The test's own client address, so its failures never share the "unknown" bucket (SEC-32).
  process.env.TRUSTED_PROXY_COUNT = "1";
  settingsBefore = await getSetting("entraSignIn");
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const role = await db.role.create({ data: { name: "SEC26 Setup", permissions: { create: [{ module: "admin.users", action: "manage" }] } } });
  ids.admin = (await db.user.create({ data: { email: `admin${MARK}`, name: "SEC26 Admin", userType: "TECHNICIAN", passwordHash, roles: { create: { roleId: role.id } } } })).id;
  ids.tech = (await db.user.create({ data: { email: `tech${MARK}`, name: "SEC26 Tech", userType: "TECHNICIAN", passwordHash } })).id;
});

afterAll(async () => {
  await saveSetting("entraSignIn", settingsBefore);
  if (envBefore === undefined) delete process.env.TRUSTED_PROXY_COUNT;
  else process.env.TRUSTED_PROXY_COUNT = envBefore;
  await cleanup();
});

describe("SEC-26: passwords kept for administrators only", () => {
  it("a refused right password gets the same answer as a wrong one or an unknown address", async () => {
    await setPasswords("admins");
    const right = await answer(`tech${MARK}`, PASSWORD);
    const wrong = await answer(`tech${MARK}`, "Wrong-pass-SEC26");
    const unknown = await answer(`nobody${MARK}`, PASSWORD);
    expect(right).toContain("Incorrect email or password.");
    expect(right).toContain("everyone else signs in with Microsoft");
    expect(wrong).toBe(right);
    expect(unknown).toBe(right);
  });

  it("counts the refused password towards the lock, and the audit log tells the two apart", async () => {
    const user = await db.user.findUniqueOrThrow({ where: { id: ids.tech } });
    expect(user.failedLoginCount).toBe(2);
    expect(await db.authAttempt.count({ where: { ip: `${ids.tech}|${IP}` } })).toBe(2);
    expect(await audits(ids.tech, "login.password_refused")).toBe(1);
    expect(await audits(ids.tech, "login.failed")).toBe(1);
  });

  it("an administrator still signs in with the password", async () => {
    await expect(login(undefined, form(`admin${MARK}`, PASSWORD))).rejects.toThrow(/^REDIRECT:/);
    expect(await audits(ids.admin, "login.password_refused")).toBe(0);
    expect(await audits(ids.admin, "login.failed")).toBe(0);
  });

  it("with passwords for everyone, the usual answer and the technician signs in", async () => {
    await setPasswords("everyone");
    const wrong = await answer(`tech${MARK}`, "Wrong-pass-SEC26");
    expect(wrong).toContain("Incorrect email or password.");
    expect(wrong).not.toContain("Microsoft");
    await expect(login(undefined, form(`tech${MARK}`, PASSWORD))).rejects.toThrow(/^REDIRECT:/);
  });
});
