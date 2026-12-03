// Phase 336: the requester's edit form in the portal is refused when it would replace a change made
// after it was opened (Phases 276 and 328). The refusal named people and statuses as the console does:
// the requester's own change from another page "by P336 Requester", an automation's "by The system",
// a paused status by its console name. It now speaks as the portal's History does: "by you", "by the
// service desk", "Waiting". Technicians keep their names, and the console's wording is unchanged.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { requesterEditable, requesterLayoutOf } from "@/lib/requests/form-layout";
import { createRequest, SYSTEM_ACTOR, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p336.int.test";
const P = "INTP336 ";
let tech: Actor;
let requester: Actor;
let templateId = "";
let openId = "";
let onHold = { id: "", name: "" };

// The requester view lets them change the status too (an open one), as Phase 113 allows.
const LAYOUT = requesterLayoutOf({ sections: [{ title: "", left: ["statusId"], right: [] }], readOnly: [] });

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const reqs = (await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs } } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const make = async (key: string, name: string, userType: "TECHNICIAN" | "REQUESTER") => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType } });
    return { id: u.id, name: u.name, type: "user" } as Actor;
  };
  tech = await make("tech", "P336 Tech", "TECHNICIAN");
  requester = await make("req", "P336 Requester", "REQUESTER");
  templateId = (await db.requestTemplate.create({ data: { name: `${P}Desk`, kind: "INCIDENT", requesterLayout: LAYOUT } })).id;
  openId = (await db.status.findFirstOrThrow({ where: { systemKey: "open" } })).id;
  // A status that stops the clock: requesters see it as "Waiting".
  onHold = await db.status.findFirstOrThrow({ where: { isActive: true, stopTimer: true, statusType: "IN_PROGRESS" }, select: { id: true, name: true } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const REFUSED = "This request was changed after you opened this page. Saving would replace those changes with the values here.";
const tick = () => new Promise((r) => setTimeout(r, 5));
const read = (id: string) => db.request.findUniqueOrThrow({ where: { id } });

/** A request raised on the portal, and a page's mark drawn now. */
async function raised(name: string) {
  const { id } = await createRequest({ kind: "INCIDENT", templateId, subject: `${P}${name}`, requesterId: requester.id! }, requester, { source: "portal", portalFields: requesterEditable(LAYOUT) });
  const seen = await seenMark("Request", id);
  return { id, seen, subject: (await read(id)).subject };
}

/** What portalEdit sends: the subject and the requester view's fields, with the page's mark. */
const portal = (id: string, fields: { subject: string; statusId?: string }, unseenSince?: Date) =>
  updateRequest(id, { customFields: {}, ...fields }, requester, {
    reason: "Edited by the requester",
    audience: "portal",
    form: true,
    portalFields: requesterEditable(LAYOUT),
    ...(unseenSince ? { unseenSince, zone: "UTC" } : {}),
  });

const refusal = (line: RegExp) => ({ message: REFUSED, fieldErrors: { overwrite: [expect.stringMatching(line)] } });

describe("the portal's refusal, as the portal's History speaks", () => {
  it("calls the requester's own save from another page theirs", async () => {
    const { id, seen, subject } = await raised("own change");
    await tick();
    await portal(id, { subject: `${subject} (B)` });
    await expect(portal(id, { subject: `${subject} (A)` }, seen)).rejects.toMatchObject(refusal(/^Subject: changed to INTP336 own change \(B\) by you, .+\.$/));
    expect((await read(id)).subject).toBe(`${subject} (B)`);
  });

  it("calls an automation's change the service desk's", async () => {
    const { id, seen, subject } = await raised("system change");
    await tick();
    await updateRequest(id, { subject: `${subject} (rule)` }, SYSTEM_ACTOR);
    await expect(portal(id, { subject: `${subject} (A)` }, seen)).rejects.toMatchObject(refusal(/^Subject: changed to INTP336 system change \(rule\) by the service desk, /));
  });

  it("names a technician, and a status as requesters see it", async () => {
    const { id, seen, subject } = await raised("status change");
    await tick();
    await updateRequest(id, { statusId: onHold.id }, tech, { reason: "Waiting for a part" });
    // The page sends the status it showed (Open) back with a new subject.
    await expect(portal(id, { subject: `${subject} (A)`, statusId: openId }, seen)).rejects.toMatchObject(refusal(/^Status: changed to Waiting by P336 Tech, /));
    expect((await read(id)).statusId).toBe(onHold.id);
  });
});

describe("the console's refusal", () => {
  it("still names the requester, an automation and a status as the console does", async () => {
    const { id, seen, subject } = await raised("console wording");
    await tick();
    await portal(id, { subject: `${subject} (portal)` });
    await expect(updateRequest(id, { subject: `${subject} (console)` }, tech, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject(
      refusal(/^Subject: changed to INTP336 console wording \(portal\) by P336 Requester, /),
    );
    const later = await seenMark("Request", id);
    await tick();
    await updateRequest(id, { statusId: onHold.id }, SYSTEM_ACTOR, { reason: "A rule paused it" });
    await expect(updateRequest(id, { statusId: openId }, tech, { unseenSince: later, zone: "UTC" })).rejects.toMatchObject(
      refusal(new RegExp(`^Status: changed to ${onHold.name} by The system, `)),
    );
  });
});
