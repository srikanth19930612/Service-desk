// Phase 280: the priority matrix's save deleted every cell and wrote back those posted, so the cells
// of an impact or urgency switched off (the page does not draw them) were lost, and a cell set to a
// priority since switched off (the page offered no such choice) was cleared. The save now changes
// only the posted cells; the page offers a cell's own inactive priority, so it posts it back.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { savePriorityCells } from "@/lib/priority-matrix";

const P = "INTP280 ";
const i = { on: "", off: "" };
const u = { on: "", off: "" };
const p = { high: "", low: "", gone: "" };

async function cleanup() {
  const impacts = (await db.impact.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((x) => x.id);
  const urgencies = (await db.urgency.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((x) => x.id);
  await db.priorityMatrix.deleteMany({ where: { OR: [{ impactId: { in: impacts } }, { urgencyId: { in: urgencies } }] } });
  await db.impact.deleteMany({ where: { id: { in: impacts } } });
  await db.urgency.deleteMany({ where: { id: { in: urgencies } } });
  await db.priority.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  i.on = (await db.impact.create({ data: { name: `${P}team`, sortOrder: 9001 } })).id;
  i.off = (await db.impact.create({ data: { name: `${P}site`, sortOrder: 9002, isActive: false } })).id;
  u.on = (await db.urgency.create({ data: { name: `${P}soon`, sortOrder: 9001 } })).id;
  u.off = (await db.urgency.create({ data: { name: `${P}later`, sortOrder: 9002, isActive: false } })).id;
  p.high = (await db.priority.create({ data: { name: `${P}high`, sortOrder: 9001 } })).id;
  p.low = (await db.priority.create({ data: { name: `${P}low`, sortOrder: 9002 } })).id;
  p.gone = (await db.priority.create({ data: { name: `${P}gone`, sortOrder: 9003, isActive: false } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The test's cells as "impact/urgency=priority", sorted. */
async function grid() {
  const names = { [i.on]: "on", [i.off]: "off", [u.on]: "on", [u.off]: "off", [p.high]: "high", [p.low]: "low", [p.gone]: "gone" };
  const cells = await db.priorityMatrix.findMany({ where: { impactId: { in: [i.on, i.off] } } });
  return cells.map((c) => `${names[c.impactId]}/${names[c.urgencyId]}=${names[c.priorityId]}`).sort();
}

describe("the priority matrix saved from its page", () => {
  it("keeps the cells of an impact or urgency switched off, and changes the cells posted", async () => {
    await db.priorityMatrix.createMany({
      data: [
        { impactId: i.on, urgencyId: u.on, priorityId: p.low },
        { impactId: i.on, urgencyId: u.off, priorityId: p.high },
        { impactId: i.off, urgencyId: u.on, priorityId: p.high },
        { impactId: i.off, urgencyId: u.off, priorityId: p.low },
      ],
    });
    // The page draws one cell here (active impact, active urgency) and it is set to high.
    const saved = await db.$transaction((tx) => savePriorityCells(tx, [{ impactId: i.on, urgencyId: u.on, priorityId: p.high }]));
    expect(saved).toEqual({ set: 1, cleared: 0 });
    expect(await grid()).toEqual(["off/off=low", "off/on=high", "on/off=high", "on/on=high"]);
  });

  it("clears a posted cell left empty, and only it", async () => {
    await db.$transaction((tx) => savePriorityCells(tx, [{ impactId: i.on, urgencyId: u.on, priorityId: null }]));
    expect(await grid()).toEqual(["off/off=low", "off/on=high", "on/off=high"]);
  });

  it("keeps a cell's inactive priority when the page posts it back", async () => {
    await db.priorityMatrix.create({ data: { impactId: i.on, urgencyId: u.on, priorityId: p.gone } });
    await db.$transaction((tx) => savePriorityCells(tx, [{ impactId: i.on, urgencyId: u.on, priorityId: p.gone }]));
    expect(await grid()).toContain("on/on=gone");
  });

  it("skips cells naming an impact, urgency or priority that no longer exists", async () => {
    const saved = await db.$transaction((tx) =>
      savePriorityCells(tx, [
        { impactId: "missing", urgencyId: u.on, priorityId: p.high },
        { impactId: i.on, urgencyId: "missing", priorityId: p.high },
        { impactId: i.on, urgencyId: u.on, priorityId: "missing" },
      ]),
    );
    expect(saved).toEqual({ set: 0, cleared: 0 });
    expect(await grid()).toContain("on/on=gone");
  });
});
