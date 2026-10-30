// Phase 107: additional fields as side panel properties. The technicians' panel may show any
// active field; the portal's only active ones shown in the portal.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { panelCustomFields } from "@/lib/request-layout-store";

const P = "INTP107 ";

async function cleanup() {
  await db.customField.deleteMany({ where: { label: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  await db.customField.createMany({
    data: [
      { key: "intp107_room", label: `${P}Room`, showInPortal: true },
      { key: "intp107_cost", label: `${P}Cost centre`, showInPortal: false },
      { key: "intp107_old", label: `${P}Old`, showInPortal: true, isActive: false },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("additional fields offered as properties", () => {
  it("are the active ones, and for the portal only those shown there", async () => {
    const ours = (list: { key: string }[]) => list.map((f) => f.key).filter((k) => k.startsWith("intp107_")).sort();
    expect(ours(await panelCustomFields())).toEqual(["intp107_cost", "intp107_room"]);
    expect(ours(await panelCustomFields(true))).toEqual(["intp107_room"]);
  });
});
