// Security review 2026-12-12, SEC-22: the console's "copy" actions (copy change, copy problem, copy
// asset, copy project, duplicate purchase order) checked only that the person could see the record
// and held the module's create right. A requester holds changes.create when ticked "May raise
// changes in the portal", and the console's pages turn requesters away, but its actions can be called
// from anywhere (see SEC-19). Copying is now a technician's only, whatever a role grants; these tests
// give a requester view and create rights on all five modules and check that every copy is refused
// and writes nothing. (Duplicating a request, the other half of SEC-22, is covered by the SEC-17 to
// SEC-20 tests.)
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { copyAssetAction } from "@/app/(console)/assets/actions";
import { copyChangeAction } from "@/app/(console)/changes/actions";
import { copyProblemAction } from "@/app/(console)/problems/actions";
import { copyProjectAction } from "@/app/(console)/projects/actions";
import { duplicatePurchaseAction } from "@/app/(console)/purchases/actions";
import { hashToken } from "@/lib/auth/session-token";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";

const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@sec22.int.test";
const P = "INTSEC22 ";
const COPIER_ROLE = "INTSEC22 Sees and creates everything";
const MODULES = ["changes", "problems", "assets", "projects", "purchases"];
type Person = "tech" | "ana";
const tokens: Record<string, string> = {};
const ids = {} as Record<Person, string>;
let anasChange = { id: "", number: 0 };

const signedInAs = (key: Person) => {
  jar.token = tokens[key];
};
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const outcome = async (run: () => Promise<unknown>) => {
  try {
    return await run();
  } catch (err) {
    return (err as Error).message;
  }
};

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const changes = (await db.change.findMany({ where: { OR: [{ title: { startsWith: P } }, { requesterId: { in: uids } }, { createdById: { in: uids } }] }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Change", entityId: { in: changes } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "Change", entityId: { in: changes } } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: uids } }, { entityType: "Change", entityId: { in: changes } }] } });
  await db.change.deleteMany({ where: { id: { in: changes } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: COPIER_ROLE } });
}

beforeAll(async () => {
  await cleanup();
  // A role no requester can be given in Setup today: view and create, everywhere, on the five modules.
  const copier = await db.role.create({
    data: { name: COPIER_ROLE, permissions: { create: MODULES.flatMap((module) => ["view", "create"].map((action) => ({ module, action, scope: "ALL" as const }))) } },
  });
  const technician = (await db.role.findUniqueOrThrow({ where: { name: "Technician" } })).id;
  const make = async (key: Person, userType: "TECHNICIAN" | "REQUESTER", roleIds: string[]) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `SEC22 ${key}`, userType, roles: { create: roleIds.map((roleId) => ({ roleId })) } } });
    tokens[key] = `sec22-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    ids[key] = u.id;
  };
  await make("tech", "TECHNICIAN", [technician, copier.id]);
  await make("ana", "REQUESTER", [copier.id]);
  const { change } = await createChange({ title: `${P}Ana's change`, requesterId: ids.ana }, { id: ids.tech, name: "SEC22 tech", type: "user" });
  anasChange = { id: change.id, number: change.number };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("SEC-22: copying records is a technician's only", () => {
  it("refuses a requester who can see the change and holds changes.create, and copies nothing", async () => {
    const before = await db.change.count({ where: { OR: [{ createdById: ids.ana }, { title: { startsWith: P } }] } });
    signedInAs("ana");
    expect(await outcome(() => copyChangeAction(anasChange.id))).toEqual({ error: "You cannot copy this change." });
    expect(await db.change.count({ where: { OR: [{ createdById: ids.ana }, { title: { startsWith: P } }] } })).toBe(before);
    expect(await db.auditLog.count({ where: { actorId: ids.ana } })).toBe(0);
  });

  it("still lets a technician copy the same change", async () => {
    signedInAs("tech");
    expect(await outcome(() => copyChangeAction(anasChange.id))).toMatch(/^REDIRECT:\/changes\/\d+$/);
  });

  it("refuses the same requester on the problem, asset, project and purchase order copies", async () => {
    // Any record will do: the role's view right is for all of them. A missing one is refused anyway.
    const problem = (await db.problem.findFirst({ where: { isDeleted: false }, select: { id: true } }))?.id ?? "none";
    const asset = (await db.asset.findFirst({ where: { isDeleted: false }, select: { id: true } }))?.id ?? "none";
    const project = (await db.project.findFirst({ where: { isDeleted: false }, select: { id: true } }))?.id ?? "none";
    const purchase = (await db.purchaseOrder.findFirst({ where: { deletedAt: null }, select: { id: true } }))?.id ?? "none";
    signedInAs("ana");
    expect(await outcome(() => copyProblemAction(problem))).toEqual({ error: "You cannot copy this problem." });
    expect(await outcome(() => copyAssetAction(asset, undefined, form({ names: `${P}asset copy` })))).toEqual({ error: "You cannot copy this asset." });
    expect(await outcome(() => copyProjectAction(project, undefined, form({ title: `${P}project copy` })))).toEqual({ error: "You cannot copy this project." });
    expect(await outcome(() => duplicatePurchaseAction(purchase))).toEqual({ error: "You cannot copy this purchase order." });
    // Nothing was written in the requester's name.
    expect(await db.auditLog.count({ where: { actorId: ids.ana } })).toBe(0);
    expect(await db.problem.count({ where: { createdById: ids.ana } })).toBe(0);
    expect(await db.asset.count({ where: { createdById: ids.ana } })).toBe(0);
    expect(await db.project.count({ where: { createdById: ids.ana } })).toBe(0);
  });
});
