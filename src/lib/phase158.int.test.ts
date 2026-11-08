// Phase 158: each person's row colours on the maintenance lists, kept on their user record per
// list, checked against the lookups they colour by, and the value each schedule is coloured by.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { colourValueOf } from "@/lib/maintenance/list";
import { readRowColourForm, rowColour } from "@/lib/row-colours";
import { rowColoursFor, saveRowColours } from "@/lib/row-colours-store";
import { colourValuesFor } from "@/lib/row-colours-values";

const MARK = "@p158.int.test";
const ids: Record<string, string> = {};

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  for (const key of ["me", "other"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P158 ${key}`, userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const known = (values: Record<string, { id: string }[]>) => (field: string) => new Set((values[field] ?? []).map((v) => v.id));

describe("row colours", () => {
  it("offer each list's own fields, with the lookups' values", async () => {
    expect(Object.keys(await colourValuesFor("maintenance.requests"))).toEqual(["status", "priority", "category", "level"]);
    expect(Object.keys(await colourValuesFor("maintenance.changes"))).toEqual(["changeType"]);
    const tasks = await colourValuesFor("maintenance.tasks");
    const priorities = await db.priority.count();
    expect(tasks.priority).toHaveLength(priorities);
  });

  it("are checked against the values the field really has", async () => {
    const values = await colourValuesFor("maintenance.requests");
    const status = values.status[0];
    const priority = values.priority[0];
    const ok = readRowColourForm("maintenance.requests", { by: "status", values: [status.id], colours: ["#123456"], fallback: "", columns: [], opacity: "70" }, known(values));
    expect(ok.ok).toBe(true);
    // A priority's id is not a status.
    const wrong = readRowColourForm("maintenance.requests", { by: "status", values: [priority.id], colours: ["#123456"], fallback: "", columns: [], opacity: "70" }, known(values));
    expect(wrong.ok).toBe(false);
  });

  it("are the person's own, per list, and Reset forgets one list only", async () => {
    const values = await colourValuesFor("maintenance.requests");
    const p = values.priority[0].id;
    await saveRowColours(ids.me, "maintenance.requests", (c) => ({ ...c, list: true, by: "priority", rules: [{ value: p, colour: "#ff0000" }], opacity: 50 }));
    await saveRowColours(ids.me, "maintenance.tasks", (c) => ({ ...c, list: true, fallback: "#00ff00" }));
    const mine = await rowColoursFor(ids.me, "maintenance.requests");
    expect(mine).toMatchObject({ list: true, by: "priority", rules: [{ value: p, colour: "#ff0000" }], opacity: 50 });
    expect((await rowColoursFor(ids.other, "maintenance.requests")).list).toBe(false);
    expect((await rowColoursFor(ids.me, "maintenance.changes")).list).toBe(false);

    await saveRowColours(ids.me, "maintenance.requests", null);
    expect((await rowColoursFor(ids.me, "maintenance.requests")).rules).toEqual([]);
    expect((await rowColoursFor(ids.me, "maintenance.tasks")).fallback).toBe("#00ff00");
  });

  it("colour a schedule by what it sets itself, and leave a value since removed to the default colour", async () => {
    const values = await colourValuesFor("maintenance.requests");
    const status = values.status[0].id;
    const schedule = { priorityId: null, changeTypeId: null, requestFields: { statusId: status } };
    await saveRowColours(ids.me, "maintenance.requests", (c) => ({ ...c, list: true, by: "status", rules: [{ value: status, colour: "#0000ff" }, { value: "gone", colour: "#ff00ff" }], fallback: "#cccccc" }));
    const prefs = await rowColoursFor(ids.me, "maintenance.requests");
    expect(rowColour(prefs, colourValueOf(schedule, prefs.by), "list")).toBe("#0000ff");
    expect(rowColour(prefs, colourValueOf({ ...schedule, requestFields: {} }, prefs.by), "list")).toBe("#cccccc");
    // Template View stays plain until its own switch is on.
    expect(rowColour(prefs, colourValueOf(schedule, prefs.by), "template")).toBeNull();
  });

  it("never store more than the person's settings", async () => {
    const row = await db.user.findUniqueOrThrow({ where: { id: ids.me }, select: { rowColours: true } });
    expect(Object.keys(row.rowColours as object).sort()).toEqual(["maintenance.requests", "maintenance.tasks"]);
  });
});
