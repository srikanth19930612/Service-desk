// Phase 108: a standalone activity saved from a form that does not show some fields (the
// default task layout) keeps their values: the form's fields are read as they are sent.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createActivity, updateActivity, type ActivityInput, type ActivityUser } from "@/lib/activities";
import { fromLocalInput } from "@/lib/local-time";
import { readTaskBase, readTaskFields } from "@/lib/tasks/fields";

const MARK = "@p108.int.test";
let actor: ActivityUser;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.activity.deleteMany({ where: { createdById: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P108 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, userType: "TECHNICIAN", groupIds: [] };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** What the activity form's action makes of the posted fields. */
const fromForm = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return { ...readTaskBase(fd, (v) => fromLocalInput(v)), ...readTaskFields(fd) } as ActivityInput;
};

describe("standalone activities and the task layout", () => {
  it("keep the fields a form did not show", async () => {
    const a = await createActivity(fromForm({ title: "P108 Patch", description: "Keep me", dueAt: "2026-11-02T10:00", percentComplete: "40" }), actor);
    // A layout without Details, Due or % completed sends only the title.
    const saved = await updateActivity(a.id, fromForm({ title: "P108 Patch all" }), actor);
    expect(saved.title).toBe("P108 Patch all");
    expect(saved.description).toBe("Keep me");
    expect(saved.dueAt).toEqual(a.dueAt);
    expect(saved.percentComplete).toBe(40);
    // A field the form shows and leaves empty is cleared.
    expect((await updateActivity(a.id, fromForm({ title: "P108 Patch all", description: "" }), actor)).description).toBeNull();
  });
});
