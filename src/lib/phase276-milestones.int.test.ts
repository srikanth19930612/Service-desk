// Phase 276: a milestone's edit page sends every field it shows, as a project's does (Phase 275). A
// save from a page opened before someone else's change is refused when it would change what they
// changed, naming who, to what and when; it goes through when it touches only other fields, when the
// change since then changed no field, and when the person saves anyway. The check comes before the
// project's rules, so a milestone closed meanwhile is told as a change, not as a complete milestone.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark, type SeenOptions } from "@/lib/edit-collisions";
import { saveMilestone, toggleMilestone } from "@/lib/projects/milestones";
import { saveProject } from "@/lib/projects/service";

const MARK = "@p276m.int.test";
const P = "INTP276M ";
type Who = { id: string; name: string; type: "user" };
let editor: Who = { id: "", name: "", type: "user" };
let other: Who = { id: "", name: "", type: "user" };
let pid = "";
const REFUSED = "This milestone was changed after you opened this page. Saving would replace those changes with the values here.";

async function cleanup() {
  const pids = (await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  const mids = (await db.projectMilestone.findMany({ where: { projectId: { in: pids } }, select: { id: true } })).map((m) => m.id);
  const ids = [...pids, ...mids];
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  // The milestones (and members) go with their projects.
  await db.project.deleteMany({ where: { id: { in: pids } } });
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
  editor = await make("editor", "P276M Editor");
  other = await make("other", "P276M Other");
  pid = (await saveProject(null, { title: `${P}project` }, editor)).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** What the page shows of a milestone: its title and one other text field. */
type Fields = { title: string; other: string | null };
const read = async (id: string): Promise<Fields> => {
  const m = await db.projectMilestone.findUniqueOrThrow({ where: { id } });
  return { title: m.title, other: m.description };
};
const save = (id: string, f: Fields, by: Who, options?: SeenOptions) => saveMilestone(pid, id, { title: f.title, description: f.other }, by, options);

// Entries a moment apart, so the history's order (and the page's mark) is plain.
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("a milestone's edit page opened before someone else's change", () => {
  /** A new milestone, the mark of an edit page drawn now, and the fields that page shows. */
  async function opened(name: string) {
    const id = (await saveMilestone(pid, null, { title: `${P}milestone ${name}` }, editor)).id;
    const seen = await seenMark("ProjectMilestone", id);
    return { id, seen, page: await read(id) };
  }

  it("is refused when its save would change what they changed, naming who, to what and when", async () => {
    const { id, seen, page } = await opened("refused");
    await tick();
    await save(id, { ...page, title: `${P}milestone refused, theirs` }, other);
    await expect(save(id, { ...page, other: "Mine" }, editor, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: REFUSED,
      fieldErrors: { overwrite: [expect.stringMatching(new RegExp(`^Title: changed to ${P}milestone refused, theirs by P276M Other, .+\\.$`))] },
    });
    expect(await read(id)).toEqual({ title: `${P}milestone refused, theirs`, other: page.other });
  });

  it("saves when it changes only other fields, or sends their new value", async () => {
    const { id, seen } = await opened("other fields");
    await tick();
    await save(id, { title: `${P}milestone other fields, theirs`, other: null }, other);
    await save(id, { title: `${P}milestone other fields, theirs`, other: "Mine" }, editor, { unseenSince: seen });
    expect(await read(id)).toEqual({ title: `${P}milestone other fields, theirs`, other: "Mine" });
  });

  it("saves when the change since then changed no field", async () => {
    const { id, seen, page } = await opened("no field");
    await tick();
    await db.auditLog.create({ data: { actorId: other.id, actorType: "user", action: "note.added", entityType: "ProjectMilestone", entityId: id, changes: { detail: "A note" } } });
    await save(id, { ...page, other: "Mine" }, editor, { unseenSince: seen });
    expect((await read(id)).other).toBe("Mine");
  });

  it("saves anyway when asked, putting the page's values back", async () => {
    const { id, page } = await opened("anyway");
    await tick();
    await save(id, { ...page, title: `${P}milestone anyway, theirs` }, other);
    await save(id, { ...page, other: "Mine" }, editor);
    expect(await read(id)).toEqual({ title: `${P}milestone anyway`, other: "Mine" });
  });

  it("saves as usual when nothing changed since it was opened", async () => {
    const { id, page } = await opened("fresh");
    await tick();
    await save(id, { ...page, title: `${P}milestone fresh, theirs` }, other);
    const seen = await seenMark("ProjectMilestone", id);
    await save(id, { ...page, title: `${P}milestone fresh, mine` }, editor, { unseenSince: seen });
    expect((await read(id)).title).toBe(`${P}milestone fresh, mine`);
  });

  it("is refused as changed, before the project's rules, when the milestone was closed meanwhile", async () => {
    // Its own project, so Restrict does not reach the other cases.
    const restricted = (await saveProject(null, { title: `${P}restricted project` }, editor)).id;
    await db.project.update({ where: { id: restricted }, data: { settings: { restrictCompleted: true } } });
    const id = (await saveMilestone(restricted, null, { title: `${P}milestone closed` }, editor)).id;
    const seen = await seenMark("ProjectMilestone", id);
    const page = await db.projectMilestone.findUniqueOrThrow({ where: { id } });
    await tick();
    // Closing writes the Status and the Actual end it stamps.
    await toggleMilestone(restricted, id, other);
    const stale = { title: `${P}milestone closed, mine`, statusId: page.statusId, actualEnd: null };
    await expect(saveMilestone(restricted, id, stale, editor, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: REFUSED,
      fieldErrors: { overwrite: expect.arrayContaining([expect.stringMatching(/^Status: changed to .+ by P276M Other, /)]) },
    });
    // Saved anyway, the project's rule still answers: what was refused above came first.
    await expect(saveMilestone(restricted, id, stale, editor)).rejects.toThrow("This milestone is complete, or its project is: only its status can change.");
    expect(await db.projectMilestone.findUniqueOrThrow({ where: { id } })).toMatchObject({ done: true, title: `${P}milestone closed` });
  });
});
