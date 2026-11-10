import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { filledTemplates } from "@/lib/requests/response-templates";
import { createRequest, SYSTEM_ACTOR, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@gaps.int.test";
let requesterId: string;
let actor: Actor;
let groupId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.responseTemplate.deleteMany({ where: { name: { startsWith: "INTGAP " } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: "INTGAP " } } });
  await db.formRule.deleteMany({ where: { name: { startsWith: "INTGAP " } } });
  await db.customField.deleteMany({ where: { key: { startsWith: "intgap_" } } });
  await db.technicianGroup.deleteMany({ where: { name: "INTGAP group" } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "Gap Requester" } });
  const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "Gap Tech", userType: "TECHNICIAN" } });
  groupId = (await db.technicianGroup.create({ data: { name: "INTGAP group" } })).id;
  requesterId = requester.id;
  actor = { id: tech.id, name: tech.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("reply and resolution templates", () => {
  it("fills placeholders and shows group templates only to members", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "Printer jams", requesterId }, actor);
    await db.responseTemplate.createMany({
      data: [
        { name: "INTGAP open", kind: "REPLY", body: "Hi {{requester.name}}, about {{request.subject}}. {{me.name}} {{unknown.key}}" },
        { name: "INTGAP group only", kind: "REPLY", body: "Group text", groupIds: [groupId] },
        { name: "INTGAP inactive", kind: "REPLY", body: "Off", isActive: false },
        { name: "INTGAP resolution", kind: "RESOLUTION", body: "Done for {{request.ref}}" },
      ],
    });
    const mine = (list: { name: string }[]) => list.map((t) => t.name).filter((n) => n.startsWith("INTGAP ")).sort();

    const outsider = await filledTemplates(r.id, "REPLY", { name: "Gap Tech", groupIds: [] });
    expect(mine(outsider)).toEqual(["INTGAP open"]);
    expect(outsider.find((t) => t.name === "INTGAP open")!.text).toBe("Hi Gap Requester, about Printer jams. Gap Tech ");

    const member = await filledTemplates(r.id, "REPLY", { name: "Gap Tech", groupIds: [groupId] });
    expect(mine(member)).toEqual(["INTGAP group only", "INTGAP open"]);

    const resolutions = await filledTemplates(r.id, "RESOLUTION", { name: "Gap Tech", groupIds: [] });
    expect(resolutions.find((t) => t.name === "INTGAP resolution")!.text).toMatch(/^Done for \S+-\d+$/);
  });
});

describe("custom request fields", () => {
  it("are enforced for technicians, limited for requesters and optional for automation", async () => {
    await db.customField.createMany({
      data: [
        { key: "intgap_asset", label: "Asset tag", type: "TEXT", required: true },
        { key: "intgap_floor", label: "Floor", type: "NUMBER", showInPortal: true },
        { key: "intgap_os", label: "Operating system", type: "SELECT", options: [{ key: "win", label: "Windows" }, { key: "mac", label: "macOS" }], showInPortal: true },
      ],
    });
    const base = { kind: "INCIDENT" as const, subject: "INTGAP laptop", requesterId };

    await expect(createRequest({ ...base, customFields: { intgap_floor: "2" } }, actor, { source: "console" })).rejects.toMatchObject({
      fieldErrors: { "cf.intgap_asset": ["Required."] },
    });
    const r = await createRequest({ ...base, customFields: { intgap_asset: "AST-7", intgap_os: "win" } }, actor, { source: "console" });
    expect(r.customFields).toEqual({ intgap_asset: "AST-7", intgap_os: "win" });

    // A requester cannot set a technician-only field, and is not asked for it.
    const requester = { id: requesterId, name: "Gap Requester", type: "user" as const };
    const p = await createRequest({ ...base, customFields: { intgap_asset: "forged", intgap_floor: "4" } }, requester, { source: "portal" });
    expect(p.customFields).toEqual({ intgap_floor: 4 });

    // Automation (maintenance runs as the system with source "console") is never blocked.
    const m = await createRequest(base, SYSTEM_ACTOR, { source: "console" });
    expect(m.customFields).toEqual({});

    // Edits record readable history; a template can hide a mandatory field.
    await updateRequest(r.id, { customFields: { intgap_asset: "AST-7", intgap_os: "mac", intgap_floor: "3" } }, actor);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityType: "Request", entityId: r.id, action: "request.updated" } });
    expect((log.changes as { changes: { label: string; from: string | null; to: string | null }[] }).changes).toEqual(
      expect.arrayContaining([
        { field: "cf.intgap_floor", label: "Floor", from: null, to: "3" },
        { field: "cf.intgap_os", label: "Operating system", from: "Windows", to: "macOS" },
      ]),
    );
    const t = await db.requestTemplate.create({ data: { name: "INTGAP no asset", kind: "INCIDENT", fieldConfig: { "cf.intgap_asset": { hidden: true } } } });
    const h = await createRequest({ ...base, templateId: t.id, customFields: {} }, actor, { source: "console" });
    expect(h.customFields).toEqual({});
  });
});

describe("form rules on the server", () => {
  it("require, hide and fill fields on submit, but never block automation", async () => {
    const category = await db.category.findFirstOrThrow({ orderBy: { name: "asc" } });
    const [level, otherLevel] = await db.level.findMany({ orderBy: { name: "asc" }, take: 2 });
    await db.customField.create({ data: { key: "intgap_serial", label: "Serial number", type: "TEXT" } });
    await db.formRule.create({
      data: {
        name: "INTGAP hardware",
        conditions: { match: "all", conditions: [{ field: "categoryId", operator: "is", value: [category.id] }] },
        actions: [
          { type: "require", field: "cf.intgap_serial" },
          { type: "hide", field: "impactDetails" },
          { type: "set", field: "levelId", value: level.id },
        ],
      },
    });
    const base = { kind: "INCIDENT" as const, subject: "INTGAP rules", requesterId, categoryId: category.id };
    // Other fields may be mandatory in this database (earlier tests); fill them so only the rule decides.
    const asset = { intgap_asset: "AST-1" };

    await expect(createRequest({ ...base, customFields: asset }, actor, { source: "console" })).rejects.toMatchObject({
      fieldErrors: { "cf.intgap_serial": ["Required."] },
    });
    const r = await createRequest({ ...base, impactDetails: "posted anyway", customFields: { ...asset, intgap_serial: "SN-1" } }, actor, { source: "console" });
    expect(r.impactDetails).toBeNull();
    expect(r.levelId).toBe(level.id);
    expect(r.customFields).toMatchObject({ intgap_serial: "SN-1" });

    // A chosen level is never overwritten by a fill-in.

    const chosen = await createRequest({ ...base, levelId: otherLevel.id, customFields: { ...asset, intgap_serial: "SN-2" } }, actor, { source: "console" });
    expect(chosen.levelId).toBe(otherLevel.id);

    const auto = await createRequest(base, SYSTEM_ACTOR, { source: "console" });
    expect(auto.levelId).toBeNull();

    // The edit form is checked too; quick updates from other screens are not.
    await expect(updateRequest(auto.id, { subject: "INTGAP rules edited", customFields: asset }, actor, { form: true })).rejects.toMatchObject({
      fieldErrors: { "cf.intgap_serial": ["Required."] },
    });
    await updateRequest(auto.id, { subject: "INTGAP rules quick" }, actor);
  });
});
