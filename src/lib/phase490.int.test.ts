// Phase 490: the requester's dropdowns. The portal's form offers categories, sub categories, items of
// its kind and makes that follow the category; the server checks each choice again; Setup renames,
// reorders and switches values; and the loader fills it all from a file, any number of times.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { followingFields, saveCategoryChoices, saveChildren } from "@/lib/requests/category-admin";
import { loadChoices, readChoiceFile, type LoadOptions } from "@/lib/requests/category-load";
import { readRequesterFields, requesterEditable, requesterLayoutOf } from "@/lib/requests/form-layout";
import { loadRequesterOptions, loadRequestOptions, suggestedPriorities } from "@/lib/requests/options";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p490.int.test";
const P = "INTP490 ";
const KEYS = ["make_oem", "asset_serial", "exact_location", "unlisted_site", "contact_mobile", "preferred_date"];
let requester: Actor;
let outsider: Actor;
const site = { own: "", other: "", foreign: "", none: "" };

const FILE = `list,category,sub category,value
incident,${P}Doors,Locks,Jammed
incident,${P}Doors,Locks,Other
service,${P}Doors,Locks,New key
service,${P}Doors,Locks,Other
incident,${P}Doors,Gates,Will not open
incident,${P}Lifts,Cabins,Stuck
make,${P}Lifts,,${P}Cato
make,${P}Doors,,${P}Bolt
make,${P}Doors,,${P}Acme
impact,,,${P}Whole site
impact,,,${P}One person
urgency,,,${P}Stopped
priority,${P}Whole site,${P}Stopped,Critical
priority,${P}One person,${P}Stopped,No such priority
`;
const load = (options: LoadOptions, text = FILE) => loadChoices(readChoiceFile(text).rows, options);

// The desk's own state, put back at the end: the default templates' views, and any of these fields there before.
let views: { id: string; requesterLayout: Prisma.JsonValue }[] = [];
let hadFields: string[] = [];

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const reqs = (await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs } }, { actorId: { in: ids } }, { entityId: "request-choices" }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs } } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.category.deleteMany({ where: { name: { startsWith: P } } });
  await db.impact.deleteMany({ where: { name: { startsWith: P } } });
  await db.urgency.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  hadFields = (await db.customField.findMany({ where: { key: { in: KEYS } } })).map((f) => f.key);
  // The loader makes the make field and the forms; on a copy that has them already these tests have nothing to show.
  expect(hadFields).toEqual([]);
  views = await db.requestTemplate.findMany({ where: { isDefault: true }, select: { id: true, requesterLayout: true } });
  const [acme, other] = [await db.customer.create({ data: { name: `${P}Acme` } }), await db.customer.create({ data: { name: `${P}Other` } })];
  site.own = (await db.site.create({ data: { name: `${P}Acme HQ`, customerId: acme.id } })).id;
  site.other = (await db.site.create({ data: { name: `${P}Acme plant`, customerId: acme.id } })).id;
  site.foreign = (await db.site.create({ data: { name: `${P}Other HQ`, customerId: other.id } })).id;
  site.none = (await db.site.create({ data: { name: `${P}Desk` } })).id;
  const u = await db.user.create({ data: { email: `req${MARK}`, name: "P490 Requester", customerId: acme.id, siteId: site.own } });
  requester = { id: u.id, name: u.name, type: "user" };
  const o = await db.user.create({ data: { email: `out${MARK}`, name: "P490 Outsider" } });
  outsider = { id: o.id, name: o.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  for (const v of views) await db.requestTemplate.update({ where: { id: v.id }, data: { requesterLayout: v.requesterLayout === null ? Prisma.DbNull : (v.requesterLayout as Prisma.InputJsonValue) } });
  await db.customField.deleteMany({ where: { key: { in: KEYS.filter((k) => !hadFields.includes(k)) } } });
  await db.$disconnect();
});

const tree = () =>
  db.category.findMany({
    where: { name: { startsWith: P } },
    orderBy: { sortOrder: "asc" },
    include: { subCategories: { orderBy: { sortOrder: "asc" }, include: { items: { orderBy: { sortOrder: "asc" } } } } },
  });
const cat = async (name: string) => (await tree()).find((c) => c.name === `${P}${name}`)!;

describe("loading the file", () => {
  it("only says what it would do until asked to do it", async () => {
    const report = await load({ form: true, impactUrgency: true });
    expect(report.added).toMatchObject({ category: 2, "sub category": 3, item: 5, make: 3, impact: 2, urgency: 1, "priority matrix cell": 1, "additional field": 6, "portal form": 2 });
    expect(await tree()).toEqual([]);
    expect(await db.customField.count({ where: { key: { in: KEYS } } })).toBe(0);
  });

  it("adds the values in the file's order, each on its kind of request", async () => {
    const report = await load({ form: true, impactUrgency: true, apply: true });
    expect(report.notes).toEqual([`Priority of "${P}One person" and "${P}Stopped": there is no priority "No such priority".`]);
    const [doors, lifts] = await tree();
    expect([doors.name, lifts.name]).toEqual([`${P}Doors`, `${P}Lifts`]);
    expect(doors.subCategories.map((s) => [s.name, s.items.map((i) => [i.name, i.kind])])).toEqual([
      ["Locks", [["Jammed", "INCIDENT"], ["Other", null], ["New key", "SERVICE_REQUEST"]]],
      ["Gates", [["Will not open", "INCIDENT"]]],
    ]);
    expect((await followingFields(doors.id))[0].choices).toEqual([`${P}Bolt`, `${P}Acme`]);
    expect((await followingFields(lifts.id))[0].choices).toEqual([`${P}Cato`]);
  });

  it("changes nothing the second time, nor what Setup changed since", async () => {
    expect((await load({ form: true, impactUrgency: true, apply: true })).added).toEqual({});
    const doors = await cat("Doors");
    const locks = doors.subCategories[0];
    // Setup switches an item off and takes a make out.
    await saveChildren(null, "item", locks.id, locks.items.map((i, n) => ({ id: i.id, name: i.name, sortOrder: 9 - n, isActive: i.name !== "Jammed", kind: i.kind })));
    const field = (await followingFields(doors.id))[0];
    await saveCategoryChoices(null, field.id, doors.id, `${P}Acme`);
    const before = await tree();
    const report = await load({ form: true, impactUrgency: true, apply: true });
    const [after, choices] = [await tree(), (await followingFields(doors.id))[0].choices];
    // Put back for the tests below, whatever the checks say.
    await saveChildren(null, "item", locks.id, locks.items.map((i) => ({ id: i.id, name: i.name, sortOrder: i.sortOrder, isActive: true, kind: i.kind })));
    await saveCategoryChoices(null, field.id, doors.id, `${P}Bolt\n${P}Acme`);
    expect(report.added).toEqual({});
    expect(report.notes).toEqual(expect.arrayContaining([`Item "Jammed" (${P}Doors > Locks) is switched off and stays so.`, `Makes of ${P}Doors taken out in Setup stay out: ${P}Bolt.`]));
    expect(after).toEqual(before);
    expect(choices).toEqual([`${P}Acme`]);
  });

  it("leaves a requester view of the template's own alone", async () => {
    const t = await db.requestTemplate.findFirstOrThrow({ where: { isDefault: true, kind: "INCIDENT" } });
    const own = { sections: [{ title: "Mine", left: ["categoryId"], right: [] }], readOnly: [] };
    await db.requestTemplate.update({ where: { id: t.id }, data: { requesterLayout: own } });
    const report = await load({ form: true, apply: true });
    expect(report.added).toEqual({});
    expect(report.notes.join("\n")).toContain(`The template "${t.name}" has a requester view of its own`);
    expect((await db.requestTemplate.findUniqueOrThrow({ where: { id: t.id } })).requesterLayout).toEqual(own);
    await db.requestTemplate.update({ where: { id: t.id }, data: { requesterLayout: Prisma.DbNull } });
    expect((await load({ form: true, apply: true })).added).toEqual({ "portal form": 1 });
  });
});

/** Raises a request the way the portal's action does: only what the default template's requester view lets the person fill in. */
async function raise(kind: "INCIDENT" | "SERVICE_REQUEST", form: Record<string, string>, who = requester, custom: Record<string, unknown> = {}) {
  const t = await db.requestTemplate.findFirstOrThrow({ where: { isDefault: true, kind } });
  const layout = requesterLayoutOf(t.requesterLayout);
  const { fields } = readRequesterFields(layout, (k) => form[k] ?? null);
  return createRequest({ kind, templateId: t.id, subject: `${P}Door`, requesterId: who.id!, ...fields, customFields: { contact_mobile: "9000000000", ...custom } }, who, { source: "portal", portalFields: requesterEditable(layout) });
}

describe("raising a request on the portal", () => {
  let good: Record<string, string>;
  const item = async (sub: string, name: string) => (await cat("Doors")).subCategories.find((s) => s.name === sub)!.items.find((i) => i.name === name)!.id;
  beforeAll(async () => {
    const doors = await cat("Doors");
    const [impact, urgency] = [await db.impact.findFirstOrThrow({ where: { name: `${P}Whole site` } }), await db.urgency.findFirstOrThrow({ where: { name: `${P}Stopped` } })];
    good = { description: "It is stuck", categoryId: doors.id, subCategoryId: doors.subCategories[0].id, itemId: await item("Locks", "Jammed"), impactId: impact.id, urgencyId: urgency.id, siteId: site.other };
  });

  it("keeps the choices, works out the priority, and technicians see them", async () => {
    const r = await raise("INCIDENT", good, requester, { make_oem: "intp490_bolt", asset_serial: "SN-1", exact_location: "Gate 2" });
    const saved = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { category: true, subCategory: true, item: true, priority: true, site: true } });
    expect([saved.category?.name, saved.subCategory?.name, saved.item?.name, saved.priority?.name, saved.site?.name]).toEqual([`${P}Doors`, "Locks", "Jammed", "Critical", `${P}Acme plant`]);
    expect(saved.customFields).toEqual({ make_oem: "intp490_bolt", asset_serial: "SN-1", exact_location: "Gate 2", contact_mobile: "9000000000" });
    expect((await suggestedPriorities(["impactId", "urgencyId"]))![`${good.impactId} ${good.urgencyId}`]).toBe("Critical");
  });

  it("asks for what the view makes mandatory, and technicians are not held to it", async () => {
    await expect(raise("INCIDENT", {}, requester, { contact_mobile: "" })).rejects.toMatchObject({
      fieldErrors: { categoryId: ["Required."], subCategoryId: ["Required."], itemId: ["Required."], description: ["Required."], impactId: ["Required."], urgencyId: ["Required."], "cf.contact_mobile": ["Required."] },
    });
    const t = await db.requestTemplate.findFirstOrThrow({ where: { isDefault: true, kind: "INCIDENT" } });
    await expect(createRequest({ kind: "INCIDENT", templateId: t.id, subject: `${P}By phone`, requesterId: requester.id! }, requester, { source: "console" })).resolves.toBeTruthy();
  });

  it("does not ask for an item where there is none of this kind", async () => {
    const gates = (await cat("Doors")).subCategories.find((s) => s.name === "Gates")!;
    const form = { ...good, subCategoryId: gates.id, itemId: "" };
    await expect(raise("INCIDENT", form)).rejects.toMatchObject({ fieldErrors: { itemId: ["Required."] } });
    await expect(raise("SERVICE_REQUEST", form)).resolves.toMatchObject({ subCategoryId: gates.id, itemId: null });
  });

  it("refuses a choice the form did not offer", async () => {
    const [doors, lifts] = [await cat("Doors"), await cat("Lifts")];
    const wrong = { itemId: ["Choose one of the choices."] };
    await expect(raise("INCIDENT", { ...good, itemId: await item("Locks", "New key") })).rejects.toMatchObject({ fieldErrors: wrong });
    await expect(raise("INCIDENT", { ...good, subCategoryId: lifts.subCategories[0].id, itemId: "" })).rejects.toBeTruthy();
    await expect(raise("INCIDENT", { ...good, categoryId: lifts.id })).rejects.toMatchObject({ fieldErrors: { subCategoryId: ["Pick a sub category of the chosen category."] } });
    await expect(raise("INCIDENT", good, requester, { make_oem: "intp490_cato" })).rejects.toMatchObject({ fieldErrors: { "cf.make_oem": ["Choose from the list."] } });
    await db.item.update({ where: { id: good.itemId }, data: { isActive: false } });
    await expect(raise("INCIDENT", good)).rejects.toMatchObject({ fieldErrors: wrong });
    await db.item.update({ where: { id: good.itemId }, data: { isActive: true } });
    await db.category.update({ where: { id: doors.id }, data: { isActive: false } });
    await expect(raise("INCIDENT", good)).rejects.toMatchObject({ fieldErrors: { categoryId: ["Choose one of the choices."] } });
    await db.category.update({ where: { id: doors.id }, data: { isActive: true } });
  });

  it("offers and takes only the person's own customer's sites", async () => {
    const offered = async (who: Actor) => (await loadRequesterOptions(["siteId"], { siteFor: [who.id!] })).site.map((s) => s.value);
    expect((await offered(requester)).sort()).toEqual([site.own, site.other].sort());
    const none = await offered(outsider);
    expect(none).toContain(site.none);
    for (const id of [site.own, site.other, site.foreign]) expect(none).not.toContain(id);
    await expect(raise("INCIDENT", { ...good, siteId: site.foreign })).rejects.toMatchObject({ fieldErrors: { siteId: ["Choose one of the choices."] } });
  });

  it("does not ask for the fields on a template that does not place them", async () => {
    const t = await db.requestTemplate.create({ data: { name: `${P}Plain`, kind: "INCIDENT" } });
    const r = await createRequest({ kind: "INCIDENT", templateId: t.id, subject: `${P}Plain`, requesterId: requester.id!, customFields: { asset_serial: "SN-9" } }, requester, { source: "portal", portalFields: requesterEditable(requesterLayoutOf(null)) });
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).customFields).toEqual({});
  });

  it("lets a requester edit a request whose choice was switched off since, and drops the make with its category", async () => {
    const lifts = await cat("Lifts");
    const r = await raise("INCIDENT", good, requester, { make_oem: "intp490_bolt" });
    await db.item.update({ where: { id: good.itemId }, data: { isActive: false } });
    const t = await db.requestTemplate.findFirstOrThrow({ where: { isDefault: true, kind: "INCIDENT" } });
    const portalFields = requesterEditable(requesterLayoutOf(t.requesterLayout));
    const edit = (fields: Record<string, unknown>, make: string) =>
      updateRequest(r.id, { subject: `${P}Door again`, ...good, ...fields, customFields: { contact_mobile: "9000000000", make_oem: make } }, requester, { audience: "portal", form: true, portalFields });
    await edit({}, "intp490_bolt");
    expect(await db.request.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ subject: `${P}Door again`, itemId: good.itemId, customFields: { make_oem: "intp490_bolt" } });
    const moved = { categoryId: lifts.id, subCategoryId: lifts.subCategories[0].id, itemId: lifts.subCategories[0].items[0].id };
    await expect(edit(moved, "intp490_bolt")).rejects.toMatchObject({ fieldErrors: { "cf.make_oem": ["Choose from the list."] } });
    await edit(moved, "");
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).customFields).toEqual({ contact_mobile: "9000000000" });
    await db.item.update({ where: { id: good.itemId }, data: { isActive: true } });
  });
});

describe("a request raised before the form asked for these", () => {
  it("can still be edited by its requester, with its old category; what it has cannot be emptied", async () => {
    const t = await db.requestTemplate.findFirstOrThrow({ where: { isDefault: true, kind: "INCIDENT" } });
    const portalFields = requesterEditable(requesterLayoutOf(t.requesterLayout));
    // A category switched off since, its sub category not, and none picked: the form cannot ask for one.
    const old = await db.category.create({ data: { name: `${P}Old`, isActive: false, subCategories: { create: { name: "Printer" } } } });
    const r = await createRequest({ kind: "INCIDENT", templateId: t.id, subject: `${P}By phone`, requesterId: requester.id! }, { ...requester }, { source: "console" });
    await db.request.update({ where: { id: r.id }, data: { categoryId: old.id } });
    const edit = (fields: Record<string, unknown>, customFields: Record<string, unknown> = {}) =>
      updateRequest(r.id, { subject: `${P}By phone, again`, description: null, categoryId: old.id, subCategoryId: null, itemId: null, impactId: null, urgencyId: null, siteId: null, ...fields, customFields }, requester, { audience: "portal", form: true, portalFields });
    await edit({}, { contact_mobile: "" });
    expect(await db.request.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ subject: `${P}By phone, again`, categoryId: old.id, subCategoryId: null });
    await expect(edit({ categoryId: null })).rejects.toMatchObject({ fieldErrors: { categoryId: ["Required."] } });
    await edit({ description: "It rings" }, { contact_mobile: "9000000001" });
    await expect(edit({ description: "It rings" }, { contact_mobile: "" })).rejects.toMatchObject({ fieldErrors: { "cf.contact_mobile": ["Required."] } });
  });
});

describe("Setup", () => {
  it("renames (two can swap names), reorders and switches off; the form follows", async () => {
    const locks = (await cat("Doors")).subCategories[0];
    const [a, b, c] = locks.items;
    const row = (i: typeof a, name: string, sortOrder: number, isActive = true) => ({ id: i.id, name, sortOrder, isActive, kind: i.kind });
    expect(await saveChildren(null, "item", locks.id, [row(a, b.name, 3), row(b, a.name, 1), row(c, c.name, 2, false)])).toEqual({ ok: true, changed: 3 });
    const offered = (await loadRequestOptions()).item.filter((i) => i.parent === locks.id).map((i) => [i.value, i.label]);
    expect(offered).toEqual([[b.id, "Jammed"], [a.id, "Other"]]);
    expect(await saveChildren(null, "item", locks.id, [row(a, "Same", 1), row(b, "Same", 2)])).toEqual({ errors: { [`name_${b.id}`]: ["This name is used twice."] } });
    expect(await saveChildren(null, "item", locks.id, [row(a, "New key", 1)])).toEqual({ errors: { [`name_${a.id}`]: ["This value is already in use."] } });
    // A row of another list is passed over.
    const elsewhere = (await cat("Lifts")).subCategories[0].items[0];
    expect(await saveChildren(null, "item", locks.id, [row(elsewhere, "Taken over", 1)])).toEqual({ ok: true, changed: 0 });
  });

  it("switches off what the file does not have only when asked", async () => {
    // Every other category on the desk would be switched off too: look at the report, and leave it at that.
    const extra = await db.category.create({ data: { name: `${P}Extra` } });
    const report = await load({ switchOffOthers: true });
    expect(report.switchedOff.category).toContain(`${P}Extra`);
    expect((await db.category.findUniqueOrThrow({ where: { id: extra.id } })).isActive).toBe(true);
    expect((await load({})).switchedOff).toEqual({});
  });
});
