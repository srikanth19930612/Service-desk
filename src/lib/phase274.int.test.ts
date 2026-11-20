// Phase 274: the edit pages of problems, changes and releases send every field they show, as the
// request's does (Phase 273). A save from a page opened before someone else's change is refused when
// it would change what they changed (an additional field too), naming who, to what and when; it goes
// through when it touches only other fields, when the change since then changed no field, and when
// the person saves anyway. Nothing of a refused save is kept.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, updateChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { seenMark, type EditedRecord } from "@/lib/edit-collisions";
import { createProblem, updateProblem } from "@/lib/problems/service";
import { createRelease, updateRelease } from "@/lib/releases/service";
import { recordWork } from "@/lib/work/items";

const MARK = "@p274.int.test";
const P = "INTP274 ";
const FLOOR = "intp274_floor";
type Who = { id: string; name: string; type: "user" };
let editor: Who = { id: "", name: "", type: "user" };
let other: Who = { id: "", name: "", type: "user" };
let standard = "";

async function cleanup() {
  const where = { title: { startsWith: P } };
  const ids = [
    ...(await db.problem.findMany({ where, select: { id: true } })),
    ...(await db.change.findMany({ where, select: { id: true } })),
    ...(await db.release.findMany({ where, select: { id: true } })),
  ].map((r) => r.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.problem.deleteMany({ where });
  await db.change.deleteMany({ where });
  await db.release.deleteMany({ where });
  await db.recordField.deleteMany({ where: { key: FLOOR } });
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
  editor = await make("editor", "P274 Editor");
  other = await make("other", "P274 Other");
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  await db.recordField.create({ data: { module: "PROBLEM", key: FLOOR, label: "INTP274 Floor", type: "TEXT", sortOrder: 9100 } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

type Options = { unseenSince?: Date; zone?: string; custom?: Record<string, unknown> };
type Patch = { title?: string; description?: string | null };
const MODULES: Record<string, { entity: EditedRecord; create: (title: string) => Promise<string>; update: (id: string, patch: Patch, by: Who, options?: Options) => Promise<unknown>; read: (id: string) => Promise<{ title: string; description: string | null }> }> = {
  problem: {
    entity: "Problem",
    create: async (title) => (await createProblem({ title }, editor)).id,
    update: (id, patch, by, options) => updateProblem(id, patch, by, options),
    read: (id) => db.problem.findUniqueOrThrow({ where: { id } }),
  },
  change: {
    entity: "Change",
    create: async (title) => (await createChange({ title, workflowId: standard }, editor, { canChooseWorkflow: true })).change.id,
    update: (id, patch, by, options) => updateChange(id, patch, by, options),
    read: (id) => db.change.findUniqueOrThrow({ where: { id } }),
  },
  release: {
    entity: "Release",
    create: async (title) => (await createRelease({ title }, editor)).id,
    update: (id, patch, by, options) => updateRelease(id, patch, by, options),
    read: (id) => db.release.findUniqueOrThrow({ where: { id } }),
  },
};

// Entries a moment apart, so the history's order (and the page's mark) is plain.
const tick = () => new Promise((r) => setTimeout(r, 5));

describe.each(Object.keys(MODULES))("a %s's edit page opened before someone else's change", (kind) => {
  const m = MODULES[kind];
  /** A new record, the mark of an edit page drawn now, and the fields that page shows. */
  async function opened(name: string) {
    const id = await m.create(`${P}${kind} ${name}`);
    const seen = await seenMark(m.entity, id);
    const r = await m.read(id);
    return { id, seen, page: { title: r.title, description: r.description } };
  }

  it("is refused when its save would change what they changed, naming who, to what and when", async () => {
    const { id, seen, page } = await opened("refused");
    await tick();
    await m.update(id, { title: `${P}${kind} refused, theirs` }, other);
    const save = m.update(id, { ...page, description: "Mine" }, editor, { unseenSince: seen, zone: "UTC" });
    await expect(save).rejects.toMatchObject({
      message: `This ${kind} was changed after you opened this page. Saving would replace those changes with the values here.`,
      fieldErrors: { overwrite: [expect.stringMatching(new RegExp(`^Title: changed to ${P}${kind} refused, theirs by P274 Other, .+\\.$`))] },
    });
    // Nothing was saved, the description included.
    expect(await m.read(id)).toMatchObject({ title: `${P}${kind} refused, theirs`, description: page.description });
  });

  it("saves when it changes only other fields, or sends their new value", async () => {
    const { id, seen } = await opened("other fields");
    await tick();
    await m.update(id, { title: `${P}${kind} other fields, theirs` }, other);
    // The page sends the title they set (the person typed the same) and its own description.
    await m.update(id, { title: `${P}${kind} other fields, theirs`, description: "Mine" }, editor, { unseenSince: seen });
    expect(await m.read(id)).toMatchObject({ title: `${P}${kind} other fields, theirs`, description: "Mine" });
  });

  it("saves when the change since then changed no field", async () => {
    const { id, seen, page } = await opened("no field");
    await tick();
    await recordWork(db, { kind: kind as "problem", id }, other, `${kind}.comment`, { detail: "A note" });
    await m.update(id, { ...page, description: "Mine" }, editor, { unseenSince: seen });
    expect((await m.read(id)).description).toBe("Mine");
  });

  it("saves anyway when asked, putting the page's values back", async () => {
    const { id, page } = await opened("anyway");
    await tick();
    await m.update(id, { title: `${P}${kind} anyway, theirs` }, other);
    await m.update(id, { ...page, description: "Mine" }, editor);
    expect(await m.read(id)).toMatchObject({ title: `${P}${kind} anyway`, description: "Mine" });
  });

  it("saves as usual when nothing changed since it was opened", async () => {
    const { id } = await opened("fresh");
    await tick();
    await m.update(id, { title: `${P}${kind} fresh, theirs` }, other);
    const seen = await seenMark(m.entity, id);
    await m.update(id, { title: `${P}${kind} fresh, mine` }, editor, { unseenSince: seen });
    expect((await m.read(id)).title).toBe(`${P}${kind} fresh, mine`);
  });
});

describe("an additional field changed since the page was opened", () => {
  it("refuses the save that would empty it again, and keeps the field", async () => {
    const id = await MODULES.problem.create(`${P}problem floor`);
    const seen = await seenMark("Problem", id);
    await tick();
    await updateProblem(id, {}, other, { custom: { [FLOOR]: "3" } });
    await expect(updateProblem(id, { description: "Mine" }, editor, { custom: { [FLOOR]: "" }, unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      fieldErrors: { overwrite: [expect.stringMatching(/^INTP274 Floor: changed to 3 by P274 Other, /)] },
    });
    const p = await db.problem.findUniqueOrThrow({ where: { id } });
    expect([(p.customFields as Record<string, unknown>)[FLOOR], p.description]).toEqual(["3", null]);
  });
});
