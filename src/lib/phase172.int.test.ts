// Phase 172: the change and release lists' views, and closing with a closure code (the lists' Close).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeViewWhere } from "@/lib/changes/list";
import { advanceStage, cancelChange, createChange, setStatus, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { releaseViewWhere } from "@/lib/releases/list";
import { cancelRelease, createRelease, setReleaseStatus } from "@/lib/releases/service";
import { getSetting, saveSetting } from "@/lib/settings";
import { addTask } from "@/lib/work/items";

const MARK = "@p172.int.test";
const P = "INTP172 ";
let owner: ChangeActor;
let standard: string;
let codes: { active: string; old: string; releaseCode: string };
let savedItsm: Awaited<ReturnType<typeof getSetting<"itsm">>>;

async function cleanup() {
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: releases.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.changeClosureCode.deleteMany({ where: { name: { startsWith: P } } });
  await db.releaseClosureCode.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const completedChange = () => db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "CHANGE", systemKey: "close.completed" } } });

/** A standard change moved on to its Close stage. */
async function inClose(title: string) {
  const { change } = await createChange({ title: `${P}${title}`, workflowId: standard, ownerId: owner.id }, owner, { canChooseWorkflow: true });
  await advanceStage(change.id, null, owner);
  await advanceStage(change.id, null, owner);
  return change.id;
}

/** A release put straight into its Closure stage. */
async function releaseInClosure(title: string) {
  const release = await createRelease({ title: `${P}${title}` }, owner);
  const status = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "RELEASE", systemKey: "closure.default" } } });
  await db.release.update({ where: { id: release.id }, data: { stage: "closure", statusId: status.id } });
  return release.id;
}

beforeAll(async () => {
  await cleanup();
  savedItsm = await getSetting("itsm");
  const u = await db.user.create({ data: { email: `owner${MARK}`, name: "P172 owner", userType: "TECHNICIAN" } });
  owner = { id: u.id, name: u.name, type: "user" };
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  codes = {
    active: (await db.changeClosureCode.create({ data: { name: `${P}Done as planned` } })).id,
    old: (await db.changeClosureCode.create({ data: { name: `${P}Retired code`, isActive: false } })).id,
    releaseCode: (await db.releaseClosureCode.create({ data: { name: `${P}Deployed` } })).id,
  };
  await saveSetting("itsm", { ...savedItsm, changeRequireClosureCode: true, releaseRequireClosureCode: true });
});

afterAll(async () => {
  await saveSetting("itsm", savedItsm);
  await cleanup();
  await db.$disconnect();
});

describe("closing with a closure code", () => {
  it("writes the code and comments with the close, so the required code is met", async () => {
    const id = await inClose("Rotate keys");
    const completed = await completedChange();
    await expect(setStatus(id, completed.id, null, owner)).rejects.toThrow(/closure code/);
    await setStatus(id, completed.id, "Done", owner, { closureCodeId: codes.active, closureComments: " Rotated on time " });
    const c = await db.change.findUniqueOrThrow({ where: { id } });
    expect(c).toMatchObject({ closureCodeId: codes.active, closureComments: "Rotated on time" });
    expect(c.completedAt).not.toBeNull();
    const history = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "change.status" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(history.changes)).toContain(`${P}Done as planned`);
  });

  it("leaves the code as it was when the close is refused", async () => {
    const id = await inClose("Patch hosts");
    await addTask({ kind: "change", id }, { title: "Still open", stage: "close" }, owner);
    const completed = await completedChange();
    await expect(setStatus(id, completed.id, null, owner, { closureCodeId: codes.active })).rejects.toThrow(/every task/);
    expect((await db.change.findUniqueOrThrow({ where: { id } })).closureCodeId).toBeNull();
    await expect(setStatus(id, completed.id, null, owner, { closureCodeId: codes.old })).rejects.toThrow(/active closure code/);
  });

  it("cancels with a code from any stage, and needs a reason", async () => {
    const { change } = await createChange({ title: `${P}Drop the migration`, workflowId: standard }, owner, { canChooseWorkflow: true });
    await expect(cancelChange(change.id, " ", owner, { closureCodeId: codes.active })).rejects.toThrow(/Say why/);
    await cancelChange(change.id, "Not needed", owner, { closureCodeId: codes.active });
    expect(await db.change.findUniqueOrThrow({ where: { id: change.id }, include: { status: true } })).toMatchObject({ closureCodeId: codes.active, stage: "close", status: { systemKey: "close.cancelled" } });
  });

  it("does the same for releases", async () => {
    const id = await releaseInClosure("Spring release");
    const completed = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "RELEASE", systemKey: "closure.completed" } } });
    await expect(setReleaseStatus(id, completed.id, null, owner)).rejects.toThrow(/closure code/);
    await setReleaseStatus(id, completed.id, null, owner, { closureCodeId: codes.releaseCode, closureComments: "Out" });
    expect(await db.release.findUniqueOrThrow({ where: { id } })).toMatchObject({ closureCodeId: codes.releaseCode, closureComments: "Out" });

    const other = await createRelease({ title: `${P}Autumn release` }, owner);
    await cancelRelease(other.id, "Merged into spring", owner, { closureComments: "See spring" });
    expect(await db.release.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({ closureComments: "See spring" });
    const cancelled = await db.release.findMany({ where: { AND: [{ title: { startsWith: P } }, releaseViewWhere("cancelled", { userId: owner.id! })] }, select: { id: true } });
    expect(cancelled.map((r) => r.id)).toEqual([other.id]);
  });
});

describe("the approved views", () => {
  it("count the CAB's approval and approval levels, ignoring levels of later stages", async () => {
    const make = async (title: string) => (await createChange({ title: `${P}${title}`, workflowId: standard, ownerId: owner.id }, owner, { canChooseWorkflow: true })).change.id;
    const byCab = await make("Approved by CAB");
    const byLevel = await make("Approved by a level");
    const waiting = await make("Level waiting");
    const rejected = await make("Level rejected");
    await make("Nothing yet");
    await db.change.update({ where: { id: byCab }, data: { cabStatus: "APPROVED" } });
    const level = (changeId: string, position: number, status: "PENDING" | "APPROVED" | "REJECTED", isActive: boolean) =>
      db.changeApprovalLevel.create({ data: { changeId, stage: "submission", position, name: `Level ${position}`, status, isActive } });
    await level(byLevel, 1, "APPROVED", false);
    await level(byLevel, 2, "PENDING", false);
    await level(waiting, 1, "APPROVED", false);
    await level(waiting, 2, "PENDING", true);
    await level(rejected, 1, "REJECTED", false);

    const ctx = { userId: owner.id!, now: new Date(), maintenanceIds: [] };
    const titles = async (view: "approved" | "myUnapproved") =>
      new Set((await db.change.findMany({ where: { AND: [{ title: { startsWith: P }, completedAt: null }, changeViewWhere(view, ctx)] }, select: { title: true } })).map((c) => c.title.slice(P.length)));
    expect(await titles("approved")).toEqual(new Set(["Approved by a level", "Approved by CAB"]));
    // "Patch hosts" (earlier, still open after its refused close) is the owner's and unapproved too.
    expect(await titles("myUnapproved")).toEqual(new Set(["Level rejected", "Level waiting", "Nothing yet", "Patch hosts"]));
  });
});
