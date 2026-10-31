// Phase 117: a new additional field made from a layout designer: a request field or a task
// field, keyed from its label, with its options when it is a pick list.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createDesignerField, DesignerFieldError } from "@/lib/designer-field";

const MARK = "@p117.int.test";
const P = "INTP117 ";
let actorId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.customField.deleteMany({ where: { label: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { label: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  actorId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P117 Admin", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a field from the designer", () => {
  it("is a request field or a task field, keyed from its label", async () => {
    const a = await createDesignerField("request", { label: `${P}Badge`, type: "TEXT", showInPortal: true }, actorId);
    expect(a.key).toBe("intp117_badge");
    const row = await db.customField.findUniqueOrThrow({ where: { key: a.key } });
    expect(row).toMatchObject({ label: `${P}Badge`, type: "TEXT", showInPortal: true, isActive: true });
    // The same label again gets the next key.
    expect((await createDesignerField("request", { label: `${P}Badge`, type: "DATE" }, actorId)).key).toBe("intp117_badge_2");

    const t = await createDesignerField("task", { label: `${P}Crew`, type: "SELECT", options: "day: Day shift\nNight shift" }, actorId);
    const task = await db.recordField.findFirstOrThrow({ where: { module: "TASK", key: t.key } });
    expect(task.options).toEqual([
      { key: "day", label: "Day shift" },
      { key: "night_shift", label: "Night shift" },
    ]);
    // Keys are per module: a task field may share a request field's key.
    expect((await createDesignerField("task", { label: `${P}Badge`, type: "TEXT" }, actorId)).key).toBe("intp117_badge");
  });

  it("needs a label, and options for a pick list", async () => {
    await expect(createDesignerField("request", { label: " ", type: "TEXT" }, actorId)).rejects.toBeInstanceOf(DesignerFieldError);
    await expect(createDesignerField("task", { label: `${P}Empty list`, type: "SELECT", options: "" }, actorId)).rejects.toMatchObject({ fieldErrors: { options: [expect.any(String)] } });
    expect(await db.recordField.count({ where: { label: `${P}Empty list` } })).toBe(0);
  });
});
