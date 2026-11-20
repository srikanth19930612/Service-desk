// Phase 231: the reference's Row Color Settings on the request list, on real data: the values each
// field offers, the editor's form checked against them, each person's colours kept beside their
// maintenance list colours, and a request's colour from its own status, priority or category.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRequest } from "@/lib/requests/service";
import { readRowColourForm, requestColourValue, rowColour } from "@/lib/row-colours";
import { rowColoursFor, saveRowColours } from "@/lib/row-colours-store";
import { colourValuesFor } from "@/lib/row-colours-values";

const MARK = "@p231.int.test";
const P = "INTP231 ";
let userId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  userId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P231 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request list's row colours", () => {
  it("offer the desk's statuses, priorities and categories", async () => {
    const values = await colourValuesFor("requests");
    expect(Object.keys(values)).toEqual(["status", "priority", "category"]);
    expect(values.status.map((v) => v.id)).toEqual((await db.status.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true } })).map((s) => s.id));
    expect(values.priority.length).toBeGreaterThan(0);
  });

  it("check the editor's form against those values", async () => {
    const values = await colourValuesFor("requests");
    const known = (field: string) => new Set((values[field] ?? []).map((v) => v.id));
    const [open, closed] = values.status;
    const read = readRowColourForm("requests", { by: "status", values: [open.id, closed.id, ""], colours: ["#F02A2A", "#22a06b", "#000000"], fallback: "#94a3b8", columns: ["status", "ref", "nope"], opacity: "40" }, known);
    expect(read).toEqual({ ok: true, value: { by: "status", rules: [{ value: open.id, colour: "#f02a2a" }, { value: closed.id, colour: "#22a06b" }], fallback: "#94a3b8", columns: ["status", "ref"], opacity: 40 } });
    // A priority's id is not a status.
    const wrong = readRowColourForm("requests", { by: "status", values: [values.priority[0].id], colours: ["#f02a2a"], fallback: "", columns: [], opacity: "100" }, known);
    expect(wrong.ok).toBe(false);
  });

  it("are each person's own, kept beside their maintenance colours", async () => {
    await saveRowColours(userId, "maintenance.requests", (c) => ({ ...c, list: true, by: "level", fallback: "#2f80ed" }));
    const status = (await colourValuesFor("requests")).status[0];
    await saveRowColours(userId, "requests", (c) => ({ ...c, list: true, by: "status", rules: [{ value: status.id, colour: "#f02a2a" }], fallback: "#94a3b8", opacity: 50 }));
    expect(await rowColoursFor(userId, "requests")).toMatchObject({ list: true, template: false, by: "status", fallback: "#94a3b8", opacity: 50 });
    expect(await rowColoursFor(userId, "maintenance.requests")).toMatchObject({ list: true, by: "level", fallback: "#2f80ed" });
    await saveRowColours(userId, "requests", null);
    expect((await rowColoursFor(userId, "requests")).list).toBe(false);
    expect((await rowColoursFor(userId, "maintenance.requests")).list).toBe(true);
  });

  it("colour a real request by its own value, the default colour for the rest", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}coloured`, requesterId: userId }, { id: userId, name: "P231 Tech", type: "user" });
    const row = await db.request.findUniqueOrThrow({ where: { id: r.id }, select: { statusId: true, priorityId: true, categoryId: true } });
    await saveRowColours(userId, "requests", (c) => ({ ...c, list: true, by: "status", rules: [{ value: row.statusId, colour: "#f02a2a" }], fallback: "#94a3b8" }));
    const prefs = await rowColoursFor(userId, "requests");
    expect(rowColour(prefs, requestColourValue(row, prefs.by), "list")).toBe("#f02a2a");
    expect(rowColour(prefs, requestColourValue(row, prefs.by), "template")).toBeNull();
    expect(rowColour({ ...prefs, by: "category" }, requestColourValue({ ...row, categoryId: null }, "category"), "list")).toBe("#94a3b8");
  });
});
