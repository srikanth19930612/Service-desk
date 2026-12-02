// Phase 331: the portal's edit page carried the time of the request's newest history entry in a
// hidden field (Phase 276), so a requester could read in the page source when the request last
// changed, even by a step they do not see. The mark is now sealed with the server's key; without
// a key the page carries the time it was drawn. A sealed mark checks a save as the plain one did.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { portalSeenMark, readSeenMark, seenMark, SEEN_FIELD, seenOptions } from "@/lib/edit-collisions";
import { DEFAULT_REQUESTER_LAYOUT, requesterEditable } from "@/lib/requests/form-layout";
import { createRequest, updateRequest, type RequestPatch } from "@/lib/requests/service";
import { canSealSecrets } from "@/lib/secret-box";
import { getSetting, saveSetting } from "@/lib/settings";

const KEY = randomBytes(32).toString("hex");
const OTHER_KEY = randomBytes(32).toString("hex");
const at = new Date("2026-11-20T14:33:21.456Z");

describe("the portal's mark (pure)", () => {
  it("is sealed when the server has a key: no time to read, and it reads back to the same time", () => {
    const mark = portalSeenMark(at, new Date(), KEY);
    expect(mark.startsWith("v1:")).toBe(true);
    expect(mark).not.toContain("2026");
    expect(Number.isNaN(new Date(mark).getTime())).toBe(true);
    expect(readSeenMark(mark, KEY)).toEqual(at);
    // Sealed afresh each time: two pages of the same request do not carry the same text.
    expect(portalSeenMark(at, new Date(), KEY)).not.toBe(mark);
  });

  it("reads as no mark when sealed with another key or tampered with", () => {
    const mark = portalSeenMark(at, new Date(), KEY);
    expect(readSeenMark(mark, OTHER_KEY)).toBeNull();
    expect(readSeenMark(`${mark.slice(0, -4)}AAAA`, KEY)).toBeNull();
    expect(readSeenMark("v1:not-base64", KEY)).toBeNull();
  });

  it("is the time the page is drawn when the server has no key", () => {
    const now = new Date("2026-12-02T09:00:00Z");
    expect(portalSeenMark(at, now, "")).toBe(now.toISOString());
    expect(readSeenMark(now.toISOString(), "")).toEqual(now);
  });

  it("still reads a plain mark (a console page, or a portal page drawn before)", () => {
    expect(readSeenMark(at.toISOString(), KEY)).toEqual(at);
  });
});

const MARK = "@p331.int.test";
const P = "INTP331 ";
type Who = { id: string; name: string; type: "user" };
const by = (u: { id: string; name: string }): Who => ({ id: u.id, name: u.name, type: "user" });
let editor: Who;
let requester: Who;
let templateId = "";
let settings: Awaited<ReturnType<typeof getSetting<"requests">>>;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  settings = await getSetting("requests");
  await saveSetting("requests", { ...settings, statusChangeReason: "NONE", statusReasonRequired: false });
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  editor = by(await db.user.create({ data: { email: `editor${MARK}`, name: "P331 Editor", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } }));
  requester = by(await db.user.create({ data: { email: `req${MARK}`, name: "P331 Requester", userType: "REQUESTER" } }));
  templateId = (await db.requestTemplate.create({ data: { name: `${P}Portal edit`, kind: "INCIDENT" } })).id;
});

afterAll(async () => {
  await saveSetting("requests", settings);
  await cleanup();
  await db.$disconnect();
});

const portal = (id: string, patch: RequestPatch, form: FormData) =>
  updateRequest(id, { customFields: {}, ...patch }, requester, {
    reason: "Edited by the requester",
    audience: "portal",
    form: true,
    portalFields: requesterEditable(DEFAULT_REQUESTER_LAYOUT),
    ...seenOptions(form, { timeZone: "UTC" }),
  });
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("a portal save carrying the sealed mark", () => {
  it.runIf(canSealSecrets())("is still refused when it would replace a change made after the page was drawn", async () => {
    const { id } = await createRequest({ kind: "INCIDENT", templateId, subject: `${P}portal sealed`, description: "Printer", requesterId: requester.id }, requester, { source: "portal" });
    const form = new FormData();
    form.set(SEEN_FIELD, portalSeenMark(await seenMark("Request", id)));
    await tick();
    await updateRequest(id, { subject: `${P}portal theirs` }, editor);
    await expect(portal(id, { subject: `${P}portal sealed`, description: "Mine" }, form)).rejects.toMatchObject({
      fieldErrors: { overwrite: [expect.stringMatching(/^Subject: changed to INTP331 portal theirs by P331 Editor, /)] },
    });
    expect((await db.request.findUniqueOrThrow({ where: { id } })).description).toBe("Printer");
  });

  it.runIf(canSealSecrets())("saves when nothing it sends changed since", async () => {
    const { id } = await createRequest({ kind: "INCIDENT", templateId, subject: `${P}portal quiet`, description: "Printer", requesterId: requester.id }, requester, { source: "portal" });
    const form = new FormData();
    form.set(SEEN_FIELD, portalSeenMark(await seenMark("Request", id)));
    await portal(id, { subject: `${P}portal quiet`, description: "Mine" }, form);
    expect((await db.request.findUniqueOrThrow({ where: { id } })).description).toBe("Mine");
  });
});
