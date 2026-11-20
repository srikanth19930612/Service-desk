// Phase 275: the edit pages of assets, CMDB items, contracts and projects send every field they show,
// as those of requests, problems, changes and releases do (Phases 273-274). A save from a page opened
// before someone else's change is refused when it would change what they changed, naming who, to what
// and when; it goes through when it touches only other fields, when the change since then changed no
// field, and when the person saves anyway. Nothing of a refused save is kept.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAsset, updateAsset } from "@/lib/assets/service";
import { saveCi } from "@/lib/cmdb/service";
import { saveContract } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { seenMark, type EditedRecord, type SeenOptions } from "@/lib/edit-collisions";
import { saveProject } from "@/lib/projects/service";

const MARK = "@p275.int.test";
const P = "INTP275 ";
type Who = { id: string; name: string; type: "user" };
let editor: Who = { id: "", name: "", type: "user" };
let other: Who = { id: "", name: "", type: "user" };
let productId = "";
let ciTypeId = "";
const START = new Date("2031-01-01T00:00:00Z");

async function cleanup() {
  const named = { name: { startsWith: P } };
  const ids = [
    ...(await db.asset.findMany({ where: named, select: { id: true } })),
    ...(await db.ci.findMany({ where: named, select: { id: true } })),
    ...(await db.contract.findMany({ where: named, select: { id: true } })),
    ...(await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } })),
  ].map((r) => r.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.asset.deleteMany({ where: named });
  await db.ci.deleteMany({ where: named });
  await db.contract.deleteMany({ where: named });
  await db.project.deleteMany({ where: { title: { startsWith: P } } });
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
  editor = await make("editor", "P275 Editor");
  other = await make("other", "P275 Other");
  productId = (await db.product.findFirstOrThrow({ orderBy: { name: "asc" }, select: { id: true } })).id;
  ciTypeId = (await db.ciType.findFirstOrThrow({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** What a page shows of each record: its name (or title) and one other text field. */
type Fields = { title: string; other: string | null };
type Module = {
  entity: EditedRecord;
  /** The label its history gives the name. */
  label: string;
  create: (title: string) => Promise<string>;
  save: (id: string, f: Fields, by: Who, options?: SeenOptions) => Promise<unknown>;
  read: (id: string) => Promise<Fields>;
};

const MODULES: Record<string, Module> = {
  asset: {
    entity: "Asset",
    label: "Name",
    create: async (title) => (await createAsset({ name: title, productId }, editor)).id,
    save: (id, f, by, options) => updateAsset(id, { name: f.title, location: f.other }, by, undefined, options),
    read: async (id) => {
      const a = await db.asset.findUniqueOrThrow({ where: { id } });
      return { title: a.name, other: a.location };
    },
  },
  CI: {
    entity: "Ci",
    label: "Name",
    create: async (title) => (await saveCi(null, { name: title, ciTypeId }, editor)).id,
    save: (id, f, by, options) => saveCi(id, { name: f.title, ciTypeId, description: f.other }, by, options),
    read: async (id) => {
      const c = await db.ci.findUniqueOrThrow({ where: { id } });
      return { title: c.name, other: c.description };
    },
  },
  contract: {
    entity: "Contract",
    label: "Name",
    create: async (title) => (await saveContract(null, { name: title, startDate: START }, editor)).id,
    save: (id, f, by, options) => saveContract(id, { name: f.title, startDate: START, description: f.other }, by, options),
    read: async (id) => {
      const c = await db.contract.findUniqueOrThrow({ where: { id } });
      return { title: c.name, other: c.description };
    },
  },
  project: {
    entity: "Project",
    label: "Title",
    create: async (title) => (await saveProject(null, { title }, editor)).id,
    save: (id, f, by, options) => saveProject(id, { title: f.title, description: f.other }, by, options),
    read: async (id) => {
      const p = await db.project.findUniqueOrThrow({ where: { id } });
      return { title: p.title, other: p.description };
    },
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
    return { id, seen, page: await m.read(id) };
  }

  it("is refused when its save would change what they changed, naming who, to what and when", async () => {
    const { id, seen, page } = await opened("refused");
    await tick();
    await m.save(id, { ...page, title: `${P}${kind} refused, theirs` }, other);
    await expect(m.save(id, { ...page, other: "Mine" }, editor, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: `This ${kind} was changed after you opened this page. Saving would replace those changes with the values here.`,
      fieldErrors: { overwrite: [expect.stringMatching(new RegExp(`^${m.label}: changed to ${P}${kind} refused, theirs by P275 Other, .+\\.$`))] },
    });
    expect(await m.read(id)).toEqual({ title: `${P}${kind} refused, theirs`, other: page.other });
  });

  it("saves when it changes only other fields, or sends their new value", async () => {
    const { id, seen } = await opened("other fields");
    await tick();
    await m.save(id, { title: `${P}${kind} other fields, theirs`, other: null }, other);
    await m.save(id, { title: `${P}${kind} other fields, theirs`, other: "Mine" }, editor, { unseenSince: seen });
    expect(await m.read(id)).toEqual({ title: `${P}${kind} other fields, theirs`, other: "Mine" });
  });

  it("saves when the change since then changed no field", async () => {
    const { id, seen, page } = await opened("no field");
    await tick();
    await db.auditLog.create({ data: { actorId: other.id, actorType: "user", action: "note.added", entityType: m.entity, entityId: id, changes: { detail: "A note" } } });
    await m.save(id, { ...page, other: "Mine" }, editor, { unseenSince: seen });
    expect((await m.read(id)).other).toBe("Mine");
  });

  it("saves anyway when asked, putting the page's values back", async () => {
    const { id, page } = await opened("anyway");
    await tick();
    await m.save(id, { ...page, title: `${P}${kind} anyway, theirs` }, other);
    await m.save(id, { ...page, other: "Mine" }, editor);
    expect(await m.read(id)).toEqual({ title: `${P}${kind} anyway`, other: "Mine" });
  });

  it("saves as usual when nothing changed since it was opened", async () => {
    const { id, page } = await opened("fresh");
    await tick();
    await m.save(id, { ...page, title: `${P}${kind} fresh, theirs` }, other);
    const seen = await seenMark(m.entity, id);
    await m.save(id, { ...page, title: `${P}${kind} fresh, mine` }, editor, { unseenSince: seen });
    expect((await m.read(id)).title).toBe(`${P}${kind} fresh, mine`);
  });
});
