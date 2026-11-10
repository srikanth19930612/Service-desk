// Phase 81: the checklist item library. Checklists use items by reference (renames and new
// choices show in every checklist; deleting an item takes it out of them), requests keep a
// copy, and an item with an input needs a fitting value before it can be ticked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkValue, addChecklistFromTemplate, parseItems, setChecklistItem } from "@/lib/requests/checklists";
import { deleteChecklistItem, importChecklistItems, ItemSchema, MAX_CHECKLIST_ITEMS, resolveItemNames, saveChecklistItem, setTemplateItems } from "@/lib/checklist-items";
import { db } from "@/lib/db";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p81.int.test";
const P = "INTP81 ";
let actor: Actor;
let actorId = "";
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.checklistTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.checklistItemDef.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const item = (name: string, inputType: "NONE" | "TEXT" | "NUMBER" | "RADIO" = "NONE", options: string[] = []) =>
  saveChecklistItem(null, ItemSchema.parse({ name: `${P}${name}`, inputType, options }), actorId);

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P81 Tech", userType: "TECHNICIAN" } });
  actorId = t.id;
  actor = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P81 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("item library", () => {
  it("checks names, inputs and radio options", async () => {
    expect(ItemSchema.safeParse({ name: "x", inputType: "RADIO", options: "Yes" }).success).toBe(false);
    expect(ItemSchema.parse({ name: " x ", inputType: "RADIO", options: "Yes\nNo\nYes\n" })).toEqual({ name: "x", inputType: "RADIO", options: ["Yes", "No"] });
    expect(ItemSchema.parse({ name: "x", inputType: "TEXT", options: "a\nb" }).options).toEqual([]);
    await item("Unique");
    await expect(item("UNIQUE")).rejects.toThrow(/exists/);
  });

  it("resolves a checklist's lines to library items, keeping order and adding new names", async () => {
    const vpn = await item("VPN");
    const ids = await resolveItemNames([`${P}vpn`, `${P}Brand new`, "", `${P}VPN`]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(vpn.id);
    expect((await db.checklistItemDef.findUniqueOrThrow({ where: { id: ids[1] } })).inputType).toBe("NONE");
    await expect(resolveItemNames(Array.from({ length: MAX_CHECKLIST_ITEMS + 1 }, (_, i) => `${P}many ${i}`))).rejects.toThrow(/25 items at most/);
  });

  it("imports items from CSV, skipping the header, known names and bad rows", async () => {
    const csv = `Item name,Additional input,Options\n${P}Imported,radio,Yes|No\n${P}Count,numeric,\n${P}Unique,text,\n${P}Bad,dropdown,\n${P}Lonely,radio,Only\n`;
    const out = await importChecklistItems(csv, actorId);
    expect(out.created).toBe(2);
    expect(out.skipped).toBe(1);
    expect(out.errors).toHaveLength(2);
    expect(await db.checklistItemDef.findUniqueOrThrow({ where: { name: `${P}Imported` } })).toMatchObject({ inputType: "RADIO", options: ["Yes", "No"] });
  });
});

describe("checklists from the library", () => {
  it("shows item edits in every checklist, while requests keep their copy", async () => {
    const verified = await item("Backup verified", "RADIO", ["Yes", "No"]);
    const disk = await item("Disk size", "NUMBER");
    const plain = await item("Label the box");
    const a = await db.checklistTemplate.create({ data: { name: `${P}Server` } });
    const b = await db.checklistTemplate.create({ data: { name: `${P}Laptop` } });
    await setTemplateItems(a.id, [verified.id, disk.id, plain.id]);
    await setTemplateItems(b.id, [plain.id, verified.id]);

    const r = await createRequest({ kind: "INCIDENT", subject: "P81 checklist", requesterId }, actor, { source: "console" });
    const c = await addChecklistFromTemplate(r.id, a.id, actor);
    expect(parseItems(c.items).map((i) => [i.text, i.input ?? null])).toEqual([
      [`${P}Backup verified`, "RADIO"],
      [`${P}Disk size`, "NUMBER"],
      [`${P}Label the box`, null],
    ]);

    // Renamed and new choices: both checklists follow; the request's copy does not.
    await saveChecklistItem(verified.id, ItemSchema.parse({ name: `${P}Backup checked`, inputType: "RADIO", options: ["Yes", "No", "Partly"] }), actorId);
    const names = async (id: string) =>
      (await db.checklistTemplateItem.findMany({ where: { templateId: id }, orderBy: { sortOrder: "asc" }, include: { item: true } })).map((e) => e.item.name);
    expect(await names(a.id)).toContain(`${P}Backup checked`);
    expect(await names(b.id)).toEqual([`${P}Label the box`, `${P}Backup checked`]);
    const copy = parseItems((await db.requestChecklist.findUniqueOrThrow({ where: { id: c.id } })).items);
    expect(copy[0]).toMatchObject({ text: `${P}Backup verified`, options: ["Yes", "No"] });

    // Deleting an item takes it out of both checklists; the request keeps its copy.
    expect(await deleteChecklistItem(plain.id, actorId)).toBe(2);
    expect(await names(b.id)).toEqual([`${P}Backup checked`]);
    expect(parseItems((await db.requestChecklist.findUniqueOrThrow({ where: { id: c.id } })).items)).toHaveLength(3);
  });

  it("needs a fitting value before an item with an input is ticked, and keeps it", async () => {
    const choice = await item("Power on", "RADIO", ["Yes", "No"]);
    const size = await item("RAM", "NUMBER");
    const t = await db.checklistTemplate.create({ data: { name: `${P}Values` } });
    await setTemplateItems(t.id, [choice.id, size.id]);
    const r = await createRequest({ kind: "INCIDENT", subject: "P81 values", requesterId }, actor, { source: "console" });
    const c = await addChecklistFromTemplate(r.id, t.id, actor);
    const items = async () => parseItems((await db.requestChecklist.findUniqueOrThrow({ where: { id: c.id } })).items);

    await expect(setChecklistItem(r.id, c.id, 0, true, actor)).rejects.toThrow(/Provide a value/);
    await expect(setChecklistItem(r.id, c.id, 0, true, actor, "Maybe")).rejects.toThrow(/one of the options/);
    await expect(setChecklistItem(r.id, c.id, 1, true, actor, "16GB")).rejects.toThrow(/number/);
    expect((await items()).every((i) => !i.done)).toBe(true);

    await setChecklistItem(r.id, c.id, 0, true, actor, "Yes");
    await setChecklistItem(r.id, c.id, 1, true, actor, "16");
    expect(await items()).toMatchObject([{ done: true, value: "Yes" }, { done: true, value: "16" }]);
    // Unticking keeps the value; ticking again without a new one reuses it.
    await setChecklistItem(r.id, c.id, 0, false, actor);
    expect((await items())[0]).toMatchObject({ done: false, value: "Yes" });
    await setChecklistItem(r.id, c.id, 0, true, actor);
    expect((await items())[0]).toMatchObject({ done: true, value: "Yes" });
    const history = await db.auditLog.findFirst({ where: { entityId: r.id, action: "checklist.done" }, orderBy: { createdAt: "desc" } });
    expect(history?.changes).toMatchObject({ value: "Yes" });
  });

  it("checks values by kind", () => {
    expect(checkValue({ text: "x", done: false, input: "NUMBER" }, " 2.50 ")).toEqual({ value: "2.5" });
    expect(checkValue({ text: "x", done: false, input: "NUMBER" }, "1e3")).toHaveProperty("error");
    expect(checkValue({ text: "x", done: false, input: "TEXT" }, "a".repeat(501))).toHaveProperty("error");
    expect(checkValue({ text: "x", done: false, input: "TEXT" }, "  ")).toHaveProperty("error");
  });
});
