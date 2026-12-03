// Phase 334: a person who may edit a record but not assign it gets the assignment on their edit page
// as it was. When someone reassigns the record after that page was drawn, the page sends the old
// assignment back. That is the page, not a choice of theirs: the save leaves the new assignment as it
// is and goes through, instead of stopping on "You cannot change who …". A different assignment that
// nobody made since the page was drawn is still theirs, and still refused (the callers' check).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, updateChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { seenMark, skipStale, type EditedRecord } from "@/lib/edit-collisions";
import { createProblem, updateProblem } from "@/lib/problems/service";
import { saveProject } from "@/lib/projects/service";
import { createRelease, updateRelease } from "@/lib/releases/service";
import { skipStaleAssignment } from "@/lib/requests/patch-permissions";
import type { ScopedUser } from "@/lib/requests/scope";
import { createRequest, updateRequest } from "@/lib/requests/service";

const MARK = "@p334.int.test";
const P = "INTP334 ";
type Who = { id: string; name: string; type: "user" };
let editor: Who = { id: "", name: "", type: "user" };
let other: Who = { id: "", name: "", type: "user" };
let third: Who = { id: "", name: "", type: "user" };
let requesterId = "";
let standard = "";

async function cleanup() {
  const titled = { title: { startsWith: P } };
  const ids = [
    ...(await db.problem.findMany({ where: titled, select: { id: true } })),
    ...(await db.change.findMany({ where: titled, select: { id: true } })),
    ...(await db.release.findMany({ where: titled, select: { id: true } })),
    ...(await db.project.findMany({ where: titled, select: { id: true } })),
    ...(await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })),
  ].map((r) => r.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.problem.deleteMany({ where: titled });
  await db.change.deleteMany({ where: titled });
  await db.release.deleteMany({ where: titled });
  await db.project.deleteMany({ where: titled });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string): Promise<Who> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
    return { id: u.id, name: u.name, type: "user" };
  };
  editor = await make("editor", "P334 Editor");
  other = await make("other", "P334 Other");
  third = await make("third", "P334 Third");
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P334 Requester", userType: "REQUESTER" } })).id;
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

// Entries a moment apart, so the history's order (and the page's mark) is plain.
const tick = () => new Promise((r) => setTimeout(r, 5));

type Module = {
  entity: EditedRecord;
  /** The field holding who works on it (its history names it so). */
  field: string;
  create: (title: string) => Promise<string>;
  /** Someone else's save of the field (an edit or Assign alike write the same history). */
  assign: (id: string, userId: string, by: Who) => Promise<unknown>;
  /** The save of the edit page's fields, with its mark. */
  save: (id: string, patch: Record<string, unknown>, by: Who, unseenSince: Date) => Promise<unknown>;
  read: (id: string) => Promise<Record<string, unknown>>;
};

const MODULES: Record<string, Module> = {
  problem: {
    entity: "Problem",
    field: "technicianId",
    create: async (title) => (await createProblem({ title }, editor)).id,
    assign: (id, userId, by) => updateProblem(id, { technicianId: userId }, by),
    save: (id, patch, by, unseenSince) => updateProblem(id, patch, by, { unseenSince }),
    read: (id) => db.problem.findUniqueOrThrow({ where: { id } }),
  },
  change: {
    entity: "Change",
    field: "ownerId",
    create: async (title) => (await createChange({ title, workflowId: standard }, editor, { canChooseWorkflow: true })).change.id,
    assign: (id, userId, by) => updateChange(id, { ownerId: userId }, by),
    save: (id, patch, by, unseenSince) => updateChange(id, patch, by, { unseenSince }),
    read: (id) => db.change.findUniqueOrThrow({ where: { id } }),
  },
  release: {
    entity: "Release",
    field: "engineerId",
    create: async (title) => (await createRelease({ title }, editor)).id,
    assign: (id, userId, by) => updateRelease(id, { engineerId: userId }, by),
    save: (id, patch, by, unseenSince) => updateRelease(id, patch, by, { unseenSince }),
    read: (id) => db.release.findUniqueOrThrow({ where: { id } }),
  },
  project: {
    entity: "Project",
    field: "ownerId",
    create: async (title) => (await saveProject(null, { title }, editor)).id,
    assign: async (id, userId, by) => saveProject(id, { title: (await db.project.findUniqueOrThrow({ where: { id } })).title, ownerId: userId }, by),
    save: (id, patch, by, unseenSince) => saveProject(id, patch as { title: string }, by, { unseenSince }),
    read: (id) => db.project.findUniqueOrThrow({ where: { id } }),
  },
};

describe.each(Object.keys(MODULES))("a %s's edit page drawn before someone else assigned it", (kind) => {
  const m = MODULES[kind];
  /** A new record, the mark of an edit page drawn now, and the fields that page shows. */
  async function opened(name: string) {
    const title = `${P}${kind} ${name}`;
    const id = await m.create(title);
    const seen = await seenMark(m.entity, id);
    const r = await m.read(id);
    return { id, seen, title, shown: r[m.field] ?? null };
  }

  it("leaves the new assignment, and the rest of the page saves", async () => {
    const { id, seen, title, shown } = await opened("reassigned");
    await tick();
    await m.assign(id, other.id, other);
    const patch: Record<string, unknown> = { title, description: "Mine", [m.field]: shown };
    const current = await m.read(id);
    expect(await skipStale(m.entity, id, seen, patch, current, [m.field])).toEqual([m.field]);
    expect(m.field in patch).toBe(false);
    // What is left is saved, with the page's mark: nothing of theirs is replaced.
    await m.save(id, patch, editor, seen);
    expect(await m.read(id)).toMatchObject({ [m.field]: other.id, description: "Mine" });
  });

  it("keeps a different assignment nobody made since: the person's own choice", async () => {
    const { id, seen, title } = await opened("chosen");
    await tick();
    const patch: Record<string, unknown> = { title, [m.field]: third.id };
    expect(await skipStale(m.entity, id, seen, patch, await m.read(id), [m.field])).toEqual([]);
    expect(patch[m.field]).toBe(third.id);
  });

  it("keeps the field when someone changed it since but the page sends it as it is now", async () => {
    const { id, seen, title } = await opened("same");
    await tick();
    await m.assign(id, other.id, other);
    const patch: Record<string, unknown> = { title, [m.field]: other.id };
    expect(await skipStale(m.entity, id, seen, patch, await m.read(id), [m.field])).toEqual([]);
    expect(patch[m.field]).toBe(other.id);
  });

  it("takes nothing out without a mark", async () => {
    const { id, title, shown } = await opened("no mark");
    await tick();
    await m.assign(id, other.id, other);
    const patch: Record<string, unknown> = { title, [m.field]: shown };
    expect(await skipStale(m.entity, id, null, patch, await m.read(id), [m.field])).toEqual([]);
    expect(m.field in patch).toBe(true);
  });
});

describe("a request's edit form from someone who may not assign", () => {
  const scoped = (id: string, assign: boolean): ScopedUser => ({
    id,
    groupIds: [],
    siteIds: [],
    grants: [
      { module: "requests", action: "view", scope: "ALL" },
      { module: "requests", action: "edit", scope: "ALL" },
      ...(assign ? [{ module: "requests", action: "assign", scope: "ALL" as const }] : []),
    ],
  });

  async function reassigned(name: string) {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}request ${name}`, requesterId }, editor);
    const seen = await seenMark("Request", r.id);
    await tick();
    await updateRequest(r.id, { technicianId: other.id }, other);
    return { id: r.id, seen };
  }

  it("leaves the technician given since the page was drawn", async () => {
    const { id, seen } = await reassigned("stale");
    const patch: Record<string, unknown> = { subject: `${P}request stale`, technicianId: null, groupId: null };
    expect(await skipStaleAssignment(scoped(editor.id, false), id, patch, seen)).toEqual(["technicianId"]);
    expect(patch).toEqual({ subject: `${P}request stale`, groupId: null });
    await updateRequest(id, patch, editor, { form: true, unseenSince: seen });
    expect((await db.request.findUniqueOrThrow({ where: { id } })).technicianId).toBe(other.id);
  });

  it("sends the page as it is for someone who may assign (the usual check decides)", async () => {
    const { id, seen } = await reassigned("assigner");
    const patch: Record<string, unknown> = { technicianId: null };
    expect(await skipStaleAssignment(scoped(editor.id, true), id, patch, seen)).toEqual([]);
    expect(patch).toEqual({ technicianId: null });
  });

  it("keeps a technician nobody gave since, for the refusal", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}request chosen`, requesterId }, editor);
    const seen = await seenMark("Request", r.id);
    const patch: Record<string, unknown> = { technicianId: third.id };
    expect(await skipStaleAssignment(scoped(editor.id, false), r.id, patch, seen)).toEqual([]);
    expect(patch).toEqual({ technicianId: third.id });
  });
});
