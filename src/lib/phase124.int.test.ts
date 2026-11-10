// Phase 124: project tasks take the task module's additional fields. A form that showed them
// saves them (a required one must be filled); a form without them keeps what the task had.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { saveProject, saveTask } from "@/lib/projects/service";

const MARK = "@p124.int.test";
const P = "INTP124 ";
let actorId = "";
const actor = () => ({ id: actorId, name: "P124 Actor", type: "user" as const });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: projects.map((p) => p.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.recordField.deleteMany({ where: { key: { startsWith: "intp124_" } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  actorId = (await db.user.create({ data: { email: `actor${MARK}`, name: "P124 Actor", userType: "TECHNICIAN" } })).id;
  await db.recordField.create({ data: { module: "TASK", key: "intp124_cost_code", label: `${P}Cost code` } });
  await db.recordField.create({ data: { module: "TASK", key: "intp124_sign_off", label: `${P}Sign-off`, required: true } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a project task's additional fields", () => {
  it("are saved from the form, required ones checked, and kept by a form without them", async () => {
    const p = await saveProject(null, { title: `${P}Refit`, ownerId: actorId }, actor());
    // The form showed the fields: a required one left empty stops the save.
    await expect(saveTask(p.id, null, { title: `${P}Paint` }, actor(), { custom: { intp124_cost_code: "CC-7" } })).rejects.toMatchObject({ fieldErrors: { "cf.intp124_sign_off": ["Required."] } });
    const t = await saveTask(p.id, null, { title: `${P}Paint` }, actor(), { custom: { intp124_cost_code: "CC-7", intp124_sign_off: "Lead" } });
    expect(t.customFields).toEqual({ intp124_cost_code: "CC-7", intp124_sign_off: "Lead" });
    // A form without the fields (a layout that hides them, or the quick forms) keeps them.
    await saveTask(p.id, t.id, { percent: 50 }, actor());
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).customFields).toEqual({ intp124_cost_code: "CC-7", intp124_sign_off: "Lead" });
    // Shown again, a cleared optional field goes.
    await saveTask(p.id, t.id, {}, actor(), { custom: { intp124_cost_code: "", intp124_sign_off: "Lead" } });
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).customFields).toEqual({ intp124_sign_off: "Lead" });
  });
});
