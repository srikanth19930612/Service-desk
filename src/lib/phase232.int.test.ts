// Phase 232: the reference's Row Color Settings on the problem and release lists, on real data: the
// values each field offers (a problem's statuses and a release's stages are fixed sets), the
// editor's form checked against them, and a real problem and release coloured by their own values.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { PROBLEM_STATUSES } from "@/lib/problems/labels";
import { createProblem } from "@/lib/problems/service";
import { createRelease } from "@/lib/releases/service";
import { RELEASE_STAGES } from "@/lib/releases/stages";
import { problemColourValue, readRowColourForm, releaseColourValue, rowColour } from "@/lib/row-colours";
import { rowColoursFor, saveRowColours } from "@/lib/row-colours-store";
import { colourValuesFor } from "@/lib/row-colours-values";

const MARK = "@p232.int.test";
const P = "INTP232 ";
let actor = { id: "", name: "P232 Tech", type: "user" as const };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const entities = [...problems, ...releases].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: entities } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: entities } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P232 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the problem and release lists' row colours", () => {
  it("offer a problem's statuses and a release's stages as fixed sets, the rest from Setup", async () => {
    const problems = await colourValuesFor("problems");
    expect(Object.keys(problems)).toEqual(["status", "priority", "category"]);
    expect(problems.status.map((v) => v.id)).toEqual([...PROBLEM_STATUSES]);
    expect(problems.status[0]).toEqual({ id: "OPEN", name: "Open", active: true });
    const releases = await colourValuesFor("releases");
    expect(Object.keys(releases)).toEqual(["stage", "type", "priority", "impact", "template", "risk"]);
    expect(releases.stage.map((v) => v.id)).toEqual(RELEASE_STAGES.map((s) => s.key));
    expect(releases.type.map((v) => v.id).sort()).toEqual((await db.releaseType.findMany({ select: { id: true } })).map((t) => t.id).sort());
    expect(releases.template.map((v) => v.id).sort()).toEqual((await db.releaseTemplate.findMany({ select: { id: true } })).map((t) => t.id).sort());
    expect(releases.risk.map((v) => v.id).sort()).toEqual((await db.changeRisk.findMany({ select: { id: true } })).map((t) => t.id).sort());
  });

  it("check the editor's form against those values", async () => {
    const problems = await colourValuesFor("problems");
    const known = (field: string) => new Set((problems[field] ?? []).map((v) => v.id));
    expect(readRowColourForm("problems", { by: "status", values: ["RESOLVED"], colours: ["#22a06b"], fallback: "", columns: ["status", "tasks"], opacity: "60" }, known)).toEqual({
      ok: true,
      value: { by: "status", rules: [{ value: "RESOLVED", colour: "#22a06b" }], fallback: null, columns: ["status", "tasks"], opacity: 60 },
    });
    // A request status id is not a problem status.
    expect(readRowColourForm("problems", { by: "status", values: ["open"], colours: ["#22a06b"], fallback: "", columns: [], opacity: "60" }, known).ok).toBe(false);
  });

  it("colour a real problem by its status and a real release by its stage", async () => {
    const problem = await createProblem({ title: `${P}Disk alerts` }, actor);
    const release = await createRelease({ title: `${P}Patch` }, actor);
    const p = await db.problem.findUniqueOrThrow({ where: { id: problem.id }, select: { status: true, priorityId: true, categoryId: true } });
    const r = await db.release.findUniqueOrThrow({ where: { id: release.id }, select: { stage: true, typeId: true, priorityId: true, impactId: true, templateId: true, riskId: true } });
    await saveRowColours(actor.id, "problems", (c) => ({ ...c, list: true, by: "status", rules: [{ value: p.status, colour: "#f02a2a" }] }));
    await saveRowColours(actor.id, "releases", (c) => ({ ...c, list: true, template: true, by: "stage", rules: [{ value: r.stage, colour: "#2f80ed" }], fallback: "#94a3b8" }));
    const [pc, rc] = await Promise.all([rowColoursFor(actor.id, "problems"), rowColoursFor(actor.id, "releases")]);
    expect(rowColour(pc, problemColourValue(p, pc.by), "list")).toBe("#f02a2a");
    expect(rowColour(pc, problemColourValue(p, pc.by), "template")).toBeNull();
    expect(rowColour(rc, releaseColourValue(r, rc.by), "template")).toBe("#2f80ed");
    expect(rowColour({ ...rc, by: "risk" }, releaseColourValue({ ...r, riskId: null }, "risk"), "list")).toBe("#94a3b8");
    // Each list keeps its own.
    await saveRowColours(actor.id, "problems", null);
    expect((await rowColoursFor(actor.id, "problems")).list).toBe(false);
    expect((await rowColoursFor(actor.id, "releases")).list).toBe(true);
  });
});
