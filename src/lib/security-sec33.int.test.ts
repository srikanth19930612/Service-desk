// Security review 2026-12-12, SEC-33: the "Users" right could give any role (to anyone, itself
// included), add any right to a role, and change the email, roles or two-factor of a full
// administrator: a takeover of the desk. Now nobody gives, takes away or acts beyond the rights
// they hold themself. A person or role with a right the editor lacks is out of their reach.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { anonymizePerson } from "@/app/(console)/admin/privacy/actions";
import { saveRole } from "@/app/(console)/admin/roles/actions";
import { changeToRequesterAction, resetTwoFactor, saveUser, sendInvite } from "@/app/(console)/admin/users/actions";
import { importUsers } from "@/app/(console)/admin/users/import/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";

const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined), set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@sec33.int.test";
const ROLE = "SEC33 ";
const ids = { usersRole: "", fullRole: "", editor: "", boss: "", peer: "" };
const emails = { boss: `boss${MARK}`, peer: `peer${MARK}` };

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: uids } }, { entityId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: uids } } });
  await db.passwordResetToken.deleteMany({ where: { userId: { in: uids } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.importRun.deleteMany({ where: { createdById: { in: uids } } }).catch(() => undefined);
  await db.user.deleteMany({ where: { id: { in: uids } } });
  const roles = (await db.role.findMany({ where: { name: { startsWith: ROLE } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Role", entityId: { in: roles } } });
  await db.role.deleteMany({ where: { id: { in: roles } } });
}

const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const run = <T,>(p: Promise<T>) => p.then((v) => v as T | string, (e: Error) => (e.message.startsWith("REDIRECT:") ? "saved" : Promise.reject(e)));
const techForm = (email: string, roleIds: string[]) => form({ name: "SEC33 Person", email, userType: "TECHNICIAN", isActive: "on", loginEnabled: "on", roleIds });
const OUT_OF_REACH = "rights you do not have";

beforeAll(async () => {
  await cleanup();
  ids.usersRole = (await db.role.create({ data: { name: `${ROLE}Users`, permissions: { create: [{ module: "admin.users", action: "manage", scope: "ALL" }] } } })).id;
  ids.fullRole = (
    await db.role.create({
      data: {
        name: `${ROLE}Full`,
        permissions: { create: [{ module: "admin.users", action: "manage", scope: "ALL" }, { module: "admin.helpdesk", action: "manage", scope: "ALL" }, { module: "requests", action: "delete", scope: "ALL" }] },
      },
    })
  ).id;
  const tech = (email: string, roleId: string) => db.user.create({ data: { email, name: "SEC33 Tech", userType: "TECHNICIAN", passwordHash: "x", roles: { create: { roleId } } } });
  ids.editor = (await tech(`editor${MARK}`, ids.usersRole)).id;
  ids.boss = (await tech(emails.boss, ids.fullRole)).id;
  ids.peer = (await tech(emails.peer, ids.usersRole)).id;
  await db.user.update({ where: { id: ids.boss }, data: { totpSecret: "v1:sealed", totpEnabledAt: new Date() } });
  jar.token = `sec33-session-${Date.now()}`;
  await db.session.create({ data: { userId: ids.editor, tokenHash: hashToken(jar.token), expiresAt: new Date(Date.now() + 3600_000) } });
});

afterAll(cleanup);

describe("SEC-33: the Users right reaches only as far as its holder's own rights", () => {
  it("cannot change the account of someone with more rights: email, roles, two-factor, password link, type, erasure", async () => {
    expect(await run(saveUser(ids.boss, undefined, techForm(`taken${MARK}`, [ids.usersRole])))).toEqual({ error: expect.stringContaining(OUT_OF_REACH) });
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.boss } })).email).toBe(emails.boss);
    expect(await resetTwoFactor(ids.boss)).toEqual({ error: expect.stringContaining(OUT_OF_REACH) });
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.boss } })).totpSecret).toBe("v1:sealed");
    expect(await sendInvite(ids.boss)).toEqual({ error: expect.stringContaining(OUT_OF_REACH) });
    expect(await db.passwordResetToken.count({ where: { userId: ids.boss } })).toBe(0);
    expect(await changeToRequesterAction(ids.boss)).toEqual({ error: expect.stringContaining(OUT_OF_REACH) });
    expect(await anonymizePerson(ids.boss, undefined, form({ confirm: "on" }))).toEqual({ error: expect.stringContaining(OUT_OF_REACH) });
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.boss } })).userType).toBe("TECHNICIAN");
  });

  it("cannot give rights it does not hold: not to itself, not to a new person", async () => {
    expect(await run(saveUser(ids.editor, undefined, techForm(`editor${MARK}`, [ids.usersRole, ids.fullRole])))).toEqual({ fieldErrors: { roleIds: [expect.stringContaining("admin.helpdesk: manage")] } });
    expect(await db.userRole.count({ where: { userId: ids.editor, roleId: ids.fullRole } })).toBe(0);
    expect(await run(saveUser(null, undefined, techForm(`new${MARK}`, [ids.fullRole])))).toEqual({ fieldErrors: { roleIds: [expect.stringContaining("cannot give rights")] } });
    expect(await db.user.count({ where: { email: `new${MARK}` } })).toBe(0);
  });

  it("still manages people within its rights, and requesters", async () => {
    expect(await run(saveUser(ids.peer, undefined, techForm(emails.peer, [ids.usersRole])))).toBe("saved");
    expect(await run(saveUser(null, undefined, techForm(`helper${MARK}`, [ids.usersRole])))).toBe("saved");
    expect(await run(saveUser(null, undefined, form({ name: "SEC33 Requester", email: `req${MARK}`, userType: "REQUESTER", isActive: "on", loginEnabled: "on" })))).toBe("saved");
  });

  it("cannot add rights to a role, or change a role with more rights, but can make roles within its own", async () => {
    const more = form({ name: `${ROLE}Users`, "perm:admin.users:manage": "ALL", "perm:admin.helpdesk:manage": "ALL" });
    expect(await run(saveRole(ids.usersRole, undefined, more))).toEqual({ error: expect.stringContaining("cannot give a role rights") });
    expect(await db.rolePermission.count({ where: { roleId: ids.usersRole } })).toBe(1);
    expect(await run(saveRole(ids.fullRole, undefined, form({ name: `${ROLE}Full`, "perm:admin.users:manage": "ALL" })))).toEqual({ error: expect.stringContaining("This role has rights you do not have") });
    expect(await db.rolePermission.count({ where: { roleId: ids.fullRole } })).toBe(3);
    expect(await run(saveRole(null, undefined, form({ name: `${ROLE}Narrow`, "perm:admin.users:manage": "ALL" })))).toBe("saved");
  });

  it("the import marks rows that reach beyond the importer's rights, and imports nothing", async () => {
    const csv = `name,email,type,roles\nBoss,${emails.boss},technician,${ROLE}Users\nNew,import${MARK},technician,${ROLE}Full\n`;
    const f = new FormData();
    f.set("file", new File([csv], "people.csv", { type: "text/csv" }));
    f.set("intent", "import");
    const result = await importUsers(undefined, f);
    expect(result?.done).toBeUndefined();
    const errors = result?.rows?.flatMap((r) => r.errors) ?? [];
    expect(errors.some((e) => e.includes(OUT_OF_REACH))).toBe(true);
    expect(errors.some((e) => e.includes("cannot give rights"))).toBe(true);
    expect(await db.user.count({ where: { email: `import${MARK}` } })).toBe(0);
  });
});
