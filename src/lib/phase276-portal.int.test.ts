// Phase 276: the requester's edit form in the portal sends the fields the requester view lets them
// change, as the console's edit page sends its own (Phase 273). A save from a portal page opened
// before someone else's change is refused when it would change what they changed, naming who, to
// what and when; changes to fields outside the requester view never refuse it (the form does not
// send them), and the requester can save anyway. Nothing of a refused save is kept.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { DEFAULT_REQUESTER_LAYOUT, requesterEditable } from "@/lib/requests/form-layout";
import { createRequest, updateRequest, type RequestPatch } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p276r.int.test";
const P = "INTP276R ";
type Who = { id: string; name: string; type: "user" };
const by = (u: { id: string; name: string }): Who => ({ id: u.id, name: u.name, type: "user" });
let editor: Who = { id: "", name: "", type: "user" };
let other: Who = { id: "", name: "", type: "user" };
let requester: Who = { id: "", name: "", type: "user" };
let templateId = "";
let settings: Awaited<ReturnType<typeof getSetting<"requests">>>;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.formRule.deleteMany({ where: { name: { startsWith: P } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  settings = await getSetting("requests");
  await saveSetting("requests", { ...settings, statusChangeReason: "NONE", statusReasonRequired: false });
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string) => by(await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } }));
  editor = await make("editor", "P276R Editor");
  other = await make("other", "P276R Other");
  requester = by(await db.user.create({ data: { email: `req${MARK}`, name: "P276R Requester", userType: "REQUESTER" } }));
  // A template of its own with no field settings and the default requester view, so another
  // test's change to the default incident template cannot hide a field these saves send.
  templateId = (await db.requestTemplate.create({ data: { name: `${P}Portal edit`, kind: "INCIDENT" } })).id;
});

afterAll(async () => {
  await saveSetting("requests", settings);
  await cleanup();
  await db.$disconnect();
});

/** The portal's edit form on the default requester view, as portalEdit sends it (its additional fields always). */
const portal = (id: string, patch: RequestPatch, opts: { unseenSince?: Date; zone?: string } = {}) =>
  updateRequest(id, { customFields: {}, ...patch }, requester, { reason: "Edited by the requester", audience: "portal", form: true, portalFields: requesterEditable(DEFAULT_REQUESTER_LAYOUT), ...opts });

/** A request the requester raised in the portal, the mark of their edit page drawn now, and what it shows. */
async function opened(name: string) {
  const { id } = await createRequest({ kind: "INCIDENT", templateId, subject: `${P}portal ${name}`, description: "Printer", requesterId: requester.id }, requester, { source: "portal" });
  const seen = await seenMark("Request", id);
  const r = await db.request.findUniqueOrThrow({ where: { id } });
  return { id, seen, page: { subject: r.subject, description: r.description } };
}

const read = (id: string) => db.request.findUniqueOrThrow({ where: { id } });
const otherPriority = async (not: string | null) => (await db.priority.findFirstOrThrow({ where: not ? { id: { not } } : {}, orderBy: { name: "asc" } })).id;
// Entries a moment apart, so the history's order (and the page's mark) is plain.
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("the requester's portal edit page opened before someone else's change", () => {
  it("is refused when its save would change what they changed, naming who, to what and when", async () => {
    const { id, seen, page } = await opened("refused");
    await tick();
    await updateRequest(id, { subject: `${P}portal theirs` }, editor);
    await expect(portal(id, { subject: page.subject, description: "Mine" }, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: "This request was changed after you opened this page. Saving would replace those changes with the values here.",
      fieldErrors: { overwrite: [expect.stringMatching(/^Subject: changed to INTP276R portal theirs by P276R Editor, .+\.$/)] },
    });
    // Nothing was saved, the description included.
    expect(await read(id)).toMatchObject({ subject: `${P}portal theirs`, description: "Printer" });
  });

  it("saves when the change since then is to fields outside the requester view (the form does not send them)", async () => {
    const { id, seen, page } = await opened("outside");
    const before = await read(id);
    const priority = await otherPriority(before.priorityId);
    await tick();
    await updateRequest(id, { technicianId: other.id, priorityId: priority }, editor);
    await portal(id, { subject: page.subject, description: "Mine" }, { unseenSince: seen, zone: "UTC" });
    expect(await read(id)).toMatchObject({ subject: page.subject, description: "Mine", technicianId: other.id, priorityId: priority });
  });

  it("saves when a form rule fills in a field outside the requester view that a technician changed", async () => {
    // The rule fills the priority whenever it is empty; the requester view does not show it.
    const priority = await otherPriority(null);
    await db.formRule.create({ data: { name: `${P}fill priority`, templateId, onCreate: false, onEdit: true, actions: [{ type: "set", field: "priorityId", value: priority }] } });
    try {
      const { id, seen, page } = await opened("rule fill-in");
      await tick();
      // The technician empties the priority after the requester's page opened.
      await updateRequest(id, { priorityId: null }, editor);
      // The requester's save fills it again (the rule's doing, not the requester's): not refused.
      await portal(id, { subject: page.subject, description: "Mine" }, { unseenSince: seen, zone: "UTC" });
      expect(await read(id)).toMatchObject({ description: "Mine", priorityId: priority });
    } finally {
      await db.formRule.deleteMany({ where: { name: `${P}fill priority` } });
    }
  });

  it("saves anyway when asked, putting the requester's values back", async () => {
    const { id, page } = await opened("anyway");
    await tick();
    await updateRequest(id, { subject: `${P}portal anyway, theirs` }, editor);
    await portal(id, { subject: page.subject, description: "Mine" });
    expect(await read(id)).toMatchObject({ subject: page.subject, description: "Mine" });
  });
});
