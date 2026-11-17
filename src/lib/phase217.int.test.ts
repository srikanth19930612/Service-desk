// Phase 217: a project's Tasks tab offers the task module's active additional fields as List view
// columns, kept for the person.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";
import { fieldColumns } from "@/lib/list-fields";
import { listFieldDefs } from "@/lib/list-fields-store";

const MARK = "@p217.int.test";
const KEYS = { crew: "intp217_crew", gone: "intp217_gone", project: "intp217_project" };
let userId = "";

async function cleanup() {
  await db.recordField.deleteMany({ where: { key: { in: Object.values(KEYS) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  userId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P217 Tech", userType: "TECHNICIAN" } })).id;
  await db.recordField.createMany({
    data: [
      { module: "TASK", key: KEYS.crew, label: "INTP217 Crew", type: "TEXT", sortOrder: 9000 },
      { module: "TASK", key: KEYS.gone, label: "INTP217 Gone", type: "TEXT", isActive: false },
      // Another module's field is not a task column.
      { module: "PROJECT", key: KEYS.project, label: "INTP217 Project", type: "TEXT" },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the Tasks tab's additional fields", () => {
  it("are the task module's active ones", async () => {
    const keys = (await listFieldDefs("projectTasks")).map((d) => d.key).filter((k) => k.startsWith("intp217_"));
    expect(keys).toEqual([KEYS.crew]);
  });

  it("can be chosen as columns, kept for the person", async () => {
    const extra = fieldColumns(await listFieldDefs("projectTasks"));
    await saveListColumns(userId, "projectTasks", ["status", `cf.${KEYS.crew}`, `cf.${KEYS.gone}`, `cf.${KEYS.project}`], extra);
    expect((await listColumnsFor(userId, "projectTasks", extra)).map((c) => c.key)).toEqual(["status", `cf.${KEYS.crew}`]);
  });
});
