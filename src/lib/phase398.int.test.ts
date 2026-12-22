// Phase 398: Phase 397 for problems, changes and releases. Their edit pages send every field they show,
// and a save from a page drawn before someone else's change is refused when it would put the old
// value back (Phase 274). A change still being saved when the page's save was made slipped past that
// check: the save read the record before the other was saved, then wrote over it without a word. Each
// save now locks the record before reading it, so it waits, and the check then sees the change. The
// lock is no stronger than the update's own, so a note or task being added does not hold a save up.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, saveStageNote, updateChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { seenMark, type EditedRecord } from "@/lib/edit-collisions";
import { createProblem, updateProblem } from "@/lib/problems/service";
import { createRelease, saveReleaseStageNote, updateRelease } from "@/lib/releases/service";
import { RELEASE_STAGE_KEYS } from "@/lib/releases/stages";
import { recordWork } from "@/lib/work/items";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
const MARK = "@p398.int.test";
const P = "INTP398 ";
type Who = { id: string; name: string; type: "user" };
let ann: Who;
let ben: Who;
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
  ann = await make("ann", "P398 Ann");
  ben = await make("ben", "P398 Ben");
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

type Options = { unseenSince?: Date; zone?: string };
type Patch = { title?: string; description?: string | null };
type Module = {
  entity: EditedRecord;
  create: (title: string) => Promise<string>;
  update: (id: string, patch: Patch, by: Who, options?: Options) => Promise<unknown>;
  read: (id: string) => Promise<{ title: string; description: string | null }>;
  /** Ben's title being saved: the record's row as his save writes it, with its history entry. */
  saving: (tx: Tx, id: string, title: string) => Promise<unknown>;
  /** A row being added to the record (a note or task), as other work on it does. */
  adding: (tx: Tx, id: string) => Promise<unknown>;
};
const MODULES: Record<"problem" | "change" | "release", Module> = {
  problem: {
    entity: "Problem",
    create: async (title) => (await createProblem({ title }, ann)).id,
    update: (id, patch, by, options) => updateProblem(id, patch, by, options),
    read: (id) => db.problem.findUniqueOrThrow({ where: { id } }),
    saving: (tx, id, title) => tx.problem.update({ where: { id }, data: { title } }),
    adding: (tx, id) => tx.workTask.create({ data: { problemId: id, title: `${P}task` } }),
  },
  change: {
    entity: "Change",
    create: async (title) => (await createChange({ title, workflowId: standard }, ann, { canChooseWorkflow: true })).change.id,
    update: (id, patch, by, options) => updateChange(id, patch, by, options),
    read: (id) => db.change.findUniqueOrThrow({ where: { id } }),
    saving: (tx, id, title) => tx.change.update({ where: { id }, data: { title } }),
    adding: (tx, id) => tx.workTask.create({ data: { changeId: id, title: `${P}task` } }),
  },
  release: {
    entity: "Release",
    create: async (title) => (await createRelease({ title }, ann)).id,
    update: (id, patch, by, options) => updateRelease(id, patch, by, options),
    read: (id) => db.release.findUniqueOrThrow({ where: { id } }),
    saving: (tx, id, title) => tx.release.update({ where: { id }, data: { title } }),
    adding: (tx, id) => tx.workTask.create({ data: { releaseId: id, title: `${P}task` } }),
  },
};

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
/** Whether the promise settles within `ms`. */
const settles = (p: Promise<unknown>, ms: number) => Promise.race([p.then(() => true, () => true), tick(ms).then(() => false)]);

/** Runs `work` in a transaction of its own and keeps that open, its changes made but not saved, until `finish`. */
async function heldOpen(work: (tx: Tx) => Promise<unknown>) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let done!: Promise<unknown>;
  await new Promise<void>((ready, failed) => {
    done = db.$transaction(async (tx) => {
      await work(tx);
      ready();
      await gate;
    });
    done.catch(failed);
  });
  return {
    finish: async () => {
      release();
      await done;
    },
  };
}

describe.each(Object.keys(MODULES) as (keyof typeof MODULES)[])("a %s's edit page saved while someone else's change is being saved", (kind) => {
  const m = MODULES[kind];

  it("is refused, naming the change, and leaves it", async () => {
    const id = await m.create(`${P}${kind} in flight`);
    const seen = await seenMark(m.entity, id);
    const page = await m.read(id);
    await tick();
    const theirs = `${P}${kind} in flight, Ben's`;
    const first = await heldOpen(async (tx) => {
      await m.saving(tx, id, theirs);
      await recordWork(tx, { kind, id }, ben, `${kind}.updated`, { changes: [{ field: "title", label: "Title", from: page.title, to: theirs }] });
    });
    const save = m.update(id, { title: page.title, description: "Ann's" }, ann, { unseenSince: seen, zone: "UTC" });
    const outcome = save.then(() => null, (e: { fieldErrors?: Record<string, string[]> }) => e.fieldErrors?.overwrite ?? null);
    await settles(outcome, 700);
    await first.finish();
    expect((await outcome)?.join(" ")).toMatch(new RegExp(`^Title: changed to ${theirs} by P398 Ben, `));
    expect(await m.read(id)).toMatchObject({ title: theirs, description: page.description });
  });

  it("is not held up by a row being added to it", async () => {
    const id = await m.create(`${P}${kind} adding`);
    const adding = await heldOpen((tx) => m.adding(tx, id));
    const save = m.update(id, { description: "Ann's" }, ann);
    const saved = await settles(save, 3000);
    await adding.finish();
    await save;
    expect(saved).toBe(true);
    expect((await m.read(id)).description).toBe("Ann's");
  });
});

// The stage notes of a change or release are kept together and rewritten whole on each save.
describe("stage notes saved at the same moment", () => {
  it.each(["change", "release"] as const)("keep both on a %s", async (kind) => {
    const m = MODULES[kind];
    const id = await m.create(`${P}${kind} notes`);
    const stages =
      kind === "change"
        ? (await db.change.findUniqueOrThrow({ where: { id }, include: { workflow: true } })).workflow.stages
        : RELEASE_STAGE_KEYS;
    const [first, second] = stages;
    // Ben's note for one stage, being saved as his save writes it.
    const ben = await heldOpen((tx) =>
      kind === "change"
        ? tx.change.update({ where: { id }, data: { stageNotes: { [first]: "Ben's" } } })
        : tx.release.update({ where: { id }, data: { stageNotes: { [first]: "Ben's" } } }),
    );
    const saving = kind === "change" ? saveStageNote(id, second, "Ann's", ann) : saveReleaseStageNote(id, second, "Ann's", ann);
    await settles(saving, 700);
    await ben.finish();
    await saving;
    const row = kind === "change" ? await db.change.findUniqueOrThrow({ where: { id } }) : await db.release.findUniqueOrThrow({ where: { id } });
    expect(row.stageNotes).toEqual({ [first]: "Ben's", [second]: "Ann's" });
  });
});