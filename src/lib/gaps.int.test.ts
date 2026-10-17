import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { filledTemplates } from "@/lib/requests/response-templates";
import { createRequest, type Actor } from "@/lib/requests/service";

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
