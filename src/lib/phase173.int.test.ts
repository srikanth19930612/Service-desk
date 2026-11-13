// Phase 173: custom views on the change and release lists (conditions, public and private views).
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { createChange, type ChangeActor } from "@/lib/changes/service";
import { CHANGE_CRITERIA, RELEASE_CRITERIA } from "@/lib/custom-view-catalogues";
import { customViewState } from "@/lib/custom-view-page";
import { CustomViewError, deleteCustomView, findCustomView, listCustomViews, saveCustomView } from "@/lib/custom-views";
import { db } from "@/lib/db";
import type { Clock, Criteria, CustomKinds } from "@/lib/record-criteria";
import { criteriaWhere } from "@/lib/record-criteria-where";
import { createRelease } from "@/lib/releases/service";
import { appTimeZone } from "@/lib/time";

const MARK = "@p173.int.test";
const P = "INTP173 ";
const FIELD = "intp173_area";
// Additional fields of the other kinds, stored as the shared custom field parser stores them:
// a JSON number, `true` when ticked (nothing when not), and a list of option keys.
const NUM = "intp173_hours";
const FLAG = "intp173_urgent";
const MULTI = "intp173_areas";
const KEYS = [FIELD, NUM, FLAG, MULTI];
const kinds: CustomKinds = { [FIELD]: "text", [NUM]: "number", [FLAG]: "flag", [MULTI]: "multi" };
let ann: ChangeActor;
let ben: ChangeActor;
// Their ids as plain strings (an actor's id may be null for the system).
let annId = "";
let benId = "";
let high: string;
const ids: Record<string, string> = {};
const clock: Clock = { now: new Date(), zone: appTimeZone(), firstWeekday: 1 };

async function cleanup() {
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.release.deleteMany({ where: { title: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { key: { in: KEYS } } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  // Their saved views go with them (cascade).
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const titles = async (criteria: Criteria) =>
  (
    await db.change.findMany({
      where: { AND: [{ title: { startsWith: P } }, criteriaWhere(criteria, CHANGE_CRITERIA, clock, kinds) as Prisma.ChangeWhereInput] },
      orderBy: { title: "asc" },
      select: { title: true },
    })
  ).map((c) => c.title.slice(P.length));
const one = (field: string, operator: Criteria["conditions"][number]["operator"], value?: string | string[]): Criteria => ({ match: "all", conditions: [{ field, operator, value }] });

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `ann${MARK}`, name: "P173 Ann", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `ben${MARK}`, name: "P173 Ben", userType: "TECHNICIAN" } });
  ann = { id: a.id, name: a.name, type: "user" };
  ben = { id: b.id, name: b.name, type: "user" };
  annId = a.id;
  benId = b.id;
  high = (await db.priority.findFirstOrThrow({ where: { name: "High" } })).id;
  await db.recordField.create({ data: { module: "CHANGE", key: FIELD, label: "INTP173 Area", type: "TEXT" } });
  await db.recordField.create({ data: { module: "CHANGE", key: NUM, label: "INTP173 Hours", type: "NUMBER" } });
  await db.recordField.create({ data: { module: "CHANGE", key: FLAG, label: "INTP173 Urgent", type: "CHECKBOX" } });
  const opts = [
    { key: "lab", label: "Lab" },
    { key: "office", label: "Office" },
  ];
  await db.recordField.create({ data: { module: "CHANGE", key: MULTI, label: "INTP173 Areas", type: "MULTI_SELECT", options: opts } });
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const make = async (title: string, data: Prisma.ChangeUncheckedUpdateInput) => {
    const { change } = await createChange({ title: `${P}${title}`, workflowId: standard }, ann, { canChooseWorkflow: true });
    await db.change.update({ where: { id: change.id }, data });
    ids[title] = change.id;
  };
  const zone = clock.zone;
  const today = DateTime.now().setZone(zone).startOf("day");
  await make("Web certificates", {
    priorityId: high,
    requesterId: annId,
    scheduledStart: today.plus({ hours: 10 }).toJSDate(),
    customFields: { [FIELD]: "North wing", [NUM]: 4.5, [FLAG]: true, [MULTI]: ["lab", "office"] },
  });
  await make("Mail relay", { requesterId: benId, scheduledStart: today.plus({ days: 3, hours: 9 }).toJSDate(), retrospective: true });
  // Created by Ann, who becomes its requester unless cleared.
  await make("Web proxy", { priorityId: high, requesterId: null, customFields: { [FIELD]: "South wing", [NUM]: 2, [MULTI]: ["office"] } });
  ids.release = (await createRelease({ title: `${P}Quarterly patching` }, ann)).id;
  await db.release.update({ where: { id: ids.release }, data: { engineerId: benId } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("conditions on real changes", () => {
  it("match text in any case, and any of several conditions", async () => {
    expect(await titles(one("title", "contains", "WEB"))).toEqual(["Web certificates", "Web proxy"]);
    expect(await titles(one("title", "notContains", "web"))).toEqual(["Mail relay"]);
    expect(
      await titles({
        match: "any",
        conditions: [
          { field: "title", operator: "startsWith", value: `${P}Mail` },
          { field: "priorityId", operator: "is", value: [high] },
        ],
      }),
    ).toEqual(["Mail relay", "Web certificates", "Web proxy"]);
  });

  it("test empty values, people by name and yes-or-no columns", async () => {
    expect(await titles(one("priorityId", "isEmpty"))).toEqual(["Mail relay"]);
    expect(await titles(one("priorityId", "isNot", [high]))).toEqual(["Mail relay"]);
    expect(await titles(one("requester", "is", "p173 ann"))).toEqual(["Web certificates"]);
    expect(await titles(one("requester", "isEmpty"))).toEqual(["Web proxy"]);
    expect(await titles(one("retrospective", "is", "true"))).toEqual(["Mail relay"]);
  });

  it("read dates as days and periods in the desk's time zone", async () => {
    expect(await titles(one("scheduledStart", "is", "today"))).toEqual(["Web certificates"]);
    expect(await titles(one("scheduledStart", "gt", "today"))).toEqual(["Mail relay"]);
    expect(await titles(one("scheduledStart", "isEmpty"))).toEqual(["Web proxy"]);
    expect(await titles(one("scheduledStart", "isNot", "today"))).toEqual(["Mail relay", "Web proxy"]);
    const day = (n: number) => DateTime.now().setZone(clock.zone).plus({ days: n }).toISODate()!;
    expect(await titles(one("scheduledStart", "between", [day(4), day(1)]))).toEqual(["Mail relay"]);
    expect(await titles(one("createdAt", "is", "today"))).toHaveLength(3);
  });

  it("test additional fields by their value", async () => {
    expect(await titles(one(`cf.${FIELD}`, "contains", "wing"))).toEqual(["Web certificates", "Web proxy"]);
    expect(await titles(one(`cf.${FIELD}`, "is", "South wing"))).toEqual(["Web proxy"]);
    expect(await titles(one(`cf.${FIELD}`, "isNot", "South wing"))).toEqual(["Mail relay", "Web certificates"]);
    expect(await titles(one(`cf.${FIELD}`, "isEmpty"))).toEqual(["Mail relay"]);
  });

  it("test numbers, ticked boxes and multi-selects as they are stored", async () => {
    expect(await titles(one(`cf.${NUM}`, "is", "4.5"))).toEqual(["Web certificates"]);
    expect(await titles(one(`cf.${NUM}`, "isNot", "4.5"))).toEqual(["Mail relay", "Web proxy"]);
    expect(await titles(one(`cf.${NUM}`, "isNotEmpty"))).toEqual(["Web certificates", "Web proxy"]);
    expect(await titles(one(`cf.${FLAG}`, "is", "true"))).toEqual(["Web certificates"]);
    expect(await titles(one(`cf.${FLAG}`, "is", "false"))).toEqual(["Mail relay", "Web proxy"]);
    expect(await titles(one(`cf.${MULTI}`, "is", "office"))).toEqual(["Web certificates", "Web proxy"]);
    expect(await titles(one(`cf.${MULTI}`, "isNot", "lab"))).toEqual(["Mail relay", "Web proxy"]);
    expect(await titles(one(`cf.${MULTI}`, "isEmpty"))).toEqual(["Mail relay"]);
  });

  it("use the release list's own columns", async () => {
    const found = await db.release.findMany({
      where: { AND: [{ title: { startsWith: P } }, criteriaWhere(one("engineerId", "is", [benId]), RELEASE_CRITERIA, clock) as Prisma.ReleaseWhereInput] },
      select: { id: true },
    });
    expect(found.map((r) => r.id)).toEqual([ids.release]);
  });
});

describe("saved views", () => {
  const web = one("title", "contains", "web");

  it("keep private views to their owner and show public ones to everyone", async () => {
    const mine = await saveCustomView({ userId: annId, module: "changes", name: "INTP173 Mine", criteria: web, isPublic: false });
    const shared = await saveCustomView({ userId: annId, module: "changes", name: "INTP173 Shared", criteria: web, isPublic: true });
    expect((await listCustomViews(annId, "changes")).map((v) => v.name)).toEqual(expect.arrayContaining(["INTP173 Mine", "INTP173 Shared"]));
    const forBen = await listCustomViews(benId, "changes");
    expect(forBen.find((v) => v.id === mine.id)).toBeUndefined();
    expect(forBen.find((v) => v.id === shared.id)).toMatchObject({ mine: false, ownerName: "P173 Ann", isPublic: true });
    expect(await findCustomView(benId, "changes", mine.id)).toBeNull();
    expect(await findCustomView(benId, "releases", shared.id)).toBeNull();
    expect(JSON.parse((await findCustomView(benId, "changes", shared.id))!.criteria)).toEqual(web);
  });

  it("let only the owner change or delete a view", async () => {
    const v = await saveCustomView({ userId: annId, module: "changes", name: "INTP173 Owned", criteria: web, isPublic: true });
    await expect(saveCustomView({ userId: benId, module: "changes", id: v.id, name: "Taken over", criteria: web, isPublic: true })).rejects.toThrow(/only your own/);
    expect(await deleteCustomView(benId, "changes", v.id)).toBe(false);
    const renamed = await saveCustomView({ userId: annId, module: "changes", id: v.id, name: "INTP173 Owned again", criteria: one("title", "contains", "mail"), isPublic: false });
    expect(renamed).toMatchObject({ id: v.id, name: "INTP173 Owned again", isPublic: false });
    expect(await deleteCustomView(annId, "changes", v.id)).toBe(true);
  });

  it("keep names unique per person and list, whatever the case", async () => {
    await saveCustomView({ userId: annId, module: "changes", name: "INTP173 Same", criteria: web, isPublic: true });
    await expect(saveCustomView({ userId: annId, module: "changes", name: "intp173 same", criteria: web, isPublic: true })).rejects.toBeInstanceOf(CustomViewError);
    // Another person, or another list, may use the name.
    await expect(saveCustomView({ userId: benId, module: "changes", name: "INTP173 Same", criteria: web, isPublic: true })).resolves.toBeTruthy();
    await expect(saveCustomView({ userId: annId, module: "releases", name: "INTP173 Same", criteria: one("title", "contains", "patch"), isPublic: true })).resolves.toBeTruthy();
    await expect(saveCustomView({ userId: annId, module: "changes", name: "  ", criteria: web, isPublic: true })).rejects.toThrow(/Name the view/);
    await expect(saveCustomView({ userId: annId, module: "changes", name: "INTP173 Empty", criteria: { match: "all", conditions: [] }, isPublic: true })).rejects.toThrow(/condition/);
  });

  it("open on the list as the view: a public one for anyone, someone's private one for nobody else", async () => {
    const shared = await saveCustomView({ userId: annId, module: "changes", name: "INTP173 Open me", criteria: web, isPublic: true });
    const hidden = await saveCustomView({ userId: annId, module: "changes", name: "INTP173 Hidden", criteria: web, isPublic: false });
    const open = await customViewState("changes", benId, { saved: shared.id });
    expect(open).toMatchObject({ active: true, missing: false, keep: { saved: shared.id }, editing: false });
    const rows = await db.change.findMany({ where: { AND: [{ title: { startsWith: P } }, open.where as Prisma.ChangeWhereInput] }, select: { id: true } });
    expect(rows.map((r) => r.id).sort()).toEqual([ids["Web certificates"], ids["Web proxy"]].sort());
    expect(await customViewState("changes", benId, { saved: hidden.id })).toMatchObject({ active: false, missing: true });
    // The owner may open it for editing; nobody else edits.
    expect((await customViewState("changes", annId, { saved: hidden.id, edit: "1" })).editing).toBe(true);
    expect((await customViewState("changes", benId, { saved: shared.id, edit: "1" })).editing).toBe(false);
  });

  it("apply conditions from the address, leaving out what no longer applies", async () => {
    const raw = JSON.stringify({ match: "all", conditions: [{ field: "title", operator: "contains", value: "proxy" }, { field: "cf.gone_field", operator: "is", value: "x" }] });
    const state = await customViewState("changes", benId, { cv: raw });
    expect(state).toMatchObject({ active: true, dropped: 1, saved: null });
    const rows = await db.change.findMany({ where: { AND: [{ title: { startsWith: P } }, state.where as Prisma.ChangeWhereInput] }, select: { id: true } });
    expect(rows.map((r) => r.id)).toEqual([ids["Web proxy"]]);
    expect(state.fields.some((f) => f.key === `cf.${FIELD}`)).toBe(true);
  });

  it("leave the request list's views as they were", async () => {
    expect(await db.savedView.count({ where: { module: "requests", isPublic: true } })).toBe(0);
  });
});
