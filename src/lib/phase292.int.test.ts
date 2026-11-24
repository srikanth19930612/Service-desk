// Phase 292: the lists a custom action's editor draws carry the choices the action already names,
// marked "(inactive)" when switched off.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chosenInAction } from "@/lib/automation/action-chosen";
import { db } from "@/lib/db";
import { withListedValues } from "@/lib/requests/criteria-chosen";
import { loadRequestOptions } from "@/lib/requests/options";

const P = "INTP292 ";

async function cleanup() {
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.status.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a custom action's own choices", () => {
  it("are added to the editor's lists, marked when switched off, and listed ones are not repeated", async () => {
    const group = await db.technicianGroup.create({ data: { name: `${P}old group`, isActive: false } });
    const status = await db.status.create({ data: { name: `${P}old status`, statusType: "IN_PROGRESS", isActive: false, sortOrder: 9999 } });
    const options = await loadRequestOptions();
    const listedStatus = options.status[0].value;

    const task = await withListedValues(options, chosenInAction("TASK", { templateId: "t", groupId: group.id, ownerId: null }).fields);
    expect(task.group.at(-1)).toEqual({ value: group.id, label: `${P}old group (inactive)` });
    expect(task.status).toBe(options.status);

    const update = await withListedValues(
      options,
      chosenInAction("FIELD_UPDATE", { set: [{ field: "statusId", value: status.id }, { field: "statusId", value: listedStatus }, { field: "groupId", value: "no-such-id" }] }).fields,
    );
    expect(update.status).toHaveLength(options.status.length + 1);
    expect(update.status.at(-1)).toEqual({ value: status.id, label: `${P}old status (inactive)` });
    // A value nobody can read back is left to the editor ("A removed value").
    expect(update.group).toHaveLength(options.group.length);

    // Nothing to add, an unknown list: the same object comes back.
    expect(await withListedValues(options, { status: [listedStatus], nonsense: ["x"] })).toBe(options);
  });
});
