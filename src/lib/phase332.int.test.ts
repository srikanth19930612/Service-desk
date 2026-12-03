// Phase 332: a field holding a day (an order's Required by, a milestone's Schedule start) is kept as
// that day's midnight UTC, and the edit pages' refusals (Phases 273-276) wrote it as the stored text,
// "changed to 2027-01-14T00:00:00.000Z". They now write it as the History does: the day, in no zone
// ("changed to 14 Jan 2027"), while a moment (an actual end stamped by Close) keeps its time. What
// the history stores is unchanged.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { saveMilestone, toggleMilestone } from "@/lib/projects/milestones";
import { saveProject, type Actor } from "@/lib/projects/service";
import { savePurchase } from "@/lib/purchases/service";

const MARK = "@p332.int.test";
const P = "INTP332 ";
const WEST = "America/New_York";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const LINES = [{ description: "Mouse", quantity: 2, unitPrice: 10 }];
let lead: Actor;
let other: Actor;

async function cleanup() {
  const pids = (await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  const mids = (await db.projectMilestone.findMany({ where: { projectId: { in: pids } }, select: { id: true } })).map((m) => m.id);
  const oids = (await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((o) => o.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const ids = [...pids, ...mids, ...oids];
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: oids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
    return { id: u.id, name: u.name, type: "user" };
  };
  lead = await make("lead", "P332 Lead");
  other = await make("other", "P332 Other");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("a purchase order's refusal", () => {
  it("names the Required by someone set as the day typed, read west of UTC", async () => {
    const id = (await savePurchase(null, { title: `${P}Monitors`, lines: LINES }, lead)).id;
    const seen = await seenMark("PurchaseOrder", id);
    await tick();
    await savePurchase(id, { title: `${P}Monitors`, requiredBy: "2027-01-14" as never, lines: LINES }, other);

    const stale = savePurchase(id, { title: `${P}Monitors`, requiredBy: "2027-02-01" as never, lines: LINES }, lead, { unseenSince: seen, zone: WEST });
    const refusal = await stale.then(
      () => null,
      (e: { fieldErrors?: { overwrite?: string[] } }) => e.fieldErrors?.overwrite ?? [],
    );
    expect(refusal).toHaveLength(1);
    expect(refusal![0]).toMatch(/^Required by: changed to 14 Jan 2027 by P332 Other, /);
    expect(refusal![0]).not.toContain("T00:00");
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id } })).requiredBy).toEqual(day("2027-01-14"));

    // The history keeps the value as it always did; only how it reads changed.
    const entry = await db.auditLog.findFirstOrThrow({ where: { entityType: "PurchaseOrder", entityId: id, action: "purchase.updated", actorId: other.id } });
    expect((entry.changes as { changes: { field: string; to: string | null }[] }).changes).toEqual([expect.objectContaining({ field: "requiredBy", from: null, to: "2027-01-14T00:00:00.000Z" })]);
  });
});

describe("a milestone's refusal", () => {
  async function planned(name: string) {
    const p = await saveProject(null, { title: `${P}${name}` }, lead);
    const m = await saveMilestone(p.id, null, { title: `${name} build`, startDate: day("2026-11-11"), dueDate: day("2026-11-14") }, lead);
    return { pid: p.id, mid: m.id };
  }

  it("names a schedule date as the day, and an actual end stamped by Close with its time", async () => {
    const { pid, mid } = await planned("dates");
    const seen = await seenMark("ProjectMilestone", mid);
    const drawn = await db.projectMilestone.findUniqueOrThrow({ where: { id: mid } });
    await tick();
    await saveMilestone(pid, mid, { title: drawn.title, startDate: day("2026-11-12"), dueDate: drawn.dueDate }, other);
    await toggleMilestone(pid, mid, other);
    const stamped = (await db.projectMilestone.findUniqueOrThrow({ where: { id: mid } })).actualEnd!;
    expect(stamped.getTime() % 86_400_000).not.toBe(0);

    const refusal = await saveMilestone(pid, mid, { title: "dates build, renamed", startDate: day("2026-11-13"), dueDate: drawn.dueDate, actualEnd: null }, lead, { unseenSince: seen, zone: "UTC" }).then(
      () => null,
      (e: { fieldErrors?: { overwrite?: string[] } }) => e.fieldErrors?.overwrite ?? [],
    );
    expect(refusal).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Schedule start: changed to 12 Nov 2026 by P332 Other, /),
        // A moment: the day and the time Close stamped, in the person's zone.
        expect.stringMatching(/^Actual end: changed to \d{1,2} \w{3} \d{4}, .+ by P332 Other, /),
      ]),
    );
    expect(refusal!.join(" ")).not.toContain("T00:00");
  });
});
