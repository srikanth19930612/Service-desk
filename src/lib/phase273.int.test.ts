// Phase 273: the request's Edit page sends every field it shows. A save from a page opened before
// someone else's change is refused when it would change a field they changed, naming who changed it,
// to what and when; it goes through when it touches only other fields, when the change since then
// changed no field (a comment alone), and when the person saves anyway.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark as markOf } from "@/lib/edit-collisions";
import { createRequest, SYSTEM_ACTOR, updateRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p273.int.test";
const P = "INTP273 ";
const by = (u: { id: string; name: string }) => ({ id: u.id, name: u.name, type: "user" as const });
const seenMark = (id: string) => markOf("Request", id);
let editor = { id: "", name: "", type: "user" as const };
let other = { id: "", name: "", type: "user" as const };
let requesterId = "";
let settings: Awaited<ReturnType<typeof getSetting<"requests">>>;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  settings = await getSetting("requests");
  await saveSetting("requests", { ...settings, statusChangeReason: "NONE", statusReasonRequired: false });
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string) => by(await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } }));
  editor = await make("editor", "P273 Editor");
  other = await make("other", "P273 Other");
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P273 Requester", userType: "REQUESTER" } })).id;
});

afterAll(async () => {
  await saveSetting("requests", settings);
  await cleanup();
  await db.$disconnect();
});

/** A new request, the mark of an edit page drawn now, and the fields that page shows. */
async function opened(name: string) {
  const { id } = await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId }, editor);
  const seen = await seenMark(id);
  const r = await db.request.findUniqueOrThrow({ where: { id } });
  const page = { subject: r.subject, technicianId: r.technicianId, priorityId: r.priorityId, groupId: r.groupId };
  return { id, seen, page };
}

const read = (id: string) => db.request.findUniqueOrThrow({ where: { id } });
const otherPriority = async (not: string | null) => (await db.priority.findFirstOrThrow({ where: not ? { id: { not } } : {}, orderBy: { name: "asc" } })).id;
// Entries a moment apart, so the history's order (and the page's mark) is plain.
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("an edit page opened before someone else's change", () => {
  it("is refused when its save would change what they changed, naming who, to what and when", async () => {
    const { id, seen, page } = await opened("refused");
    await tick();
    await updateRequest(id, { technicianId: other.id }, other);
    const priority = await otherPriority(page.priorityId);
    await updateRequest(id, { priorityId: priority }, SYSTEM_ACTOR);
    const save = updateRequest(id, { ...page, subject: `${P}refused, edited` }, editor, { form: true, unseenSince: seen, zone: "UTC" });
    await expect(save).rejects.toMatchObject({
      message: expect.stringContaining("changed after you opened this page"),
      fieldErrors: {
        overwrite: [
          expect.stringMatching(/^Technician: changed to P273 Other by P273 Other, .+\.$/),
          expect.stringMatching(/^Priority: changed to .+ by The system, /),
        ],
      },
    });
    // Nothing was saved, the subject included.
    expect(await read(id)).toMatchObject({ subject: `${P}refused`, technicianId: other.id, priorityId: priority });
  });

  it("saves when it changes only other fields, or sends their new values", async () => {
    const { id, seen, page } = await opened("other fields");
    await tick();
    await updateRequest(id, { technicianId: other.id }, other);
    // The template hides the technician: the page does not send it.
    const shown = { subject: page.subject, priorityId: page.priorityId, groupId: page.groupId };
    await updateRequest(id, { ...shown, subject: `${P}other fields, edited` }, editor, { form: true, unseenSince: seen });
    expect(await read(id)).toMatchObject({ subject: `${P}other fields, edited`, technicianId: other.id });
    // A page sending their technician (the person picked the same) is not refused either.
    const same = await opened("same value");
    await tick();
    await updateRequest(same.id, { technicianId: other.id }, other);
    await updateRequest(same.id, { ...same.page, technicianId: other.id, subject: `${P}same value, edited` }, editor, { form: true, unseenSince: same.seen });
    expect(await read(same.id)).toMatchObject({ subject: `${P}same value, edited`, technicianId: other.id });
  });

  it("saves when the change since then changed no field (a comment alone)", async () => {
    const { id, seen, page } = await opened("comment");
    await tick();
    await updateRequest(id, {}, other, { reason: "Called the requester", keepComment: true });
    const priority = await otherPriority(page.priorityId);
    await updateRequest(id, { ...page, priorityId: priority }, editor, { form: true, unseenSince: seen });
    expect((await read(id)).priorityId).toBe(priority);
  });

  it("saves anyway when asked, putting the page's values back", async () => {
    const { id, page } = await opened("anyway");
    await tick();
    await updateRequest(id, { technicianId: other.id }, other);
    await updateRequest(id, { ...page, subject: `${P}anyway, edited` }, editor, { form: true });
    expect(await read(id)).toMatchObject({ subject: `${P}anyway, edited`, technicianId: null });
  });

  it("saves as usual when nothing changed since it was opened", async () => {
    const { id, page } = await opened("fresh");
    await tick();
    await updateRequest(id, { technicianId: other.id }, other);
    const seen = await seenMark(id);
    await updateRequest(id, { ...page, technicianId: editor.id }, editor, { form: true, unseenSince: seen });
    expect((await read(id)).technicianId).toBe(editor.id);
  });
});
