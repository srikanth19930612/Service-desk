// Phase 441: the mails to customers have a banner in the desk's colours and show the stage a request
// is at. The colours are the organisation's, or two an administrator picks.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { saveMailLook } from "@/app/(console)/admin/notifications/actions";
import { db } from "@/lib/db";
import { MAIL_ACCENTS } from "@/lib/mail/mail-colours";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const who = vi.hoisted(() => ({ id: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/session", () => ({ requireAdmin: async () => ({ id: who.id }) }));

const MARK = "@p441.int.test";
let before: Awaited<ReturnType<typeof getSetting<"mailLook">>>;
let asha: Actor;
let tech: Actor;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  before = await getSetting("mailLook");
  await cleanup();
  const mk = async (key: string, userType: "REQUESTER" | "TECHNICIAN"): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P441 ${key}`, userType } });
    return { id: u.id, name: u.name, type: "user" };
  };
  asha = await mk("asha", "REQUESTER");
  tech = await mk("tech", "TECHNICIAN");
  who.id = tech.id!;
});

afterAll(async () => {
  await saveSetting("mailLook", before);
  await cleanup();
  await db.$disconnect();
});

const save = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return saveMailLook({}, form);
};
const raise = (subject: string) => createRequest({ kind: "INCIDENT", subject, requesterId: asha.id!, description: "x" }, asha);
const lastMail = async (id: string) => (await db.emailMessage.findFirstOrThrow({ where: { entityId: id, toAddresses: { has: `asha${MARK}` } }, orderBy: { createdAt: "desc" } })) as { htmlBody: string; textBody: string };

describe("the look of the mails to customers", () => {
  it("uses the organisation's colour until colours are picked, then those", async () => {
    expect(await save({ mailOwn: "", mailMain: "#1f0a4d", mailMark: "#e1061a" })).toMatchObject({ ok: true });
    expect(await getSetting("mailLook")).toEqual({ main: null, mark: null });
    const own = MAIL_ACCENTS[(await getSetting("appearance")).accent];
    expect((await lastMail((await raise("P441 first")).id)).htmlBody).toContain(`bgcolor="${own}"`);

    expect(await save({ mailOwn: "on", mailMain: "#1F0A4D", mailMark: "#e1061a" })).toMatchObject({ ok: true });
    const r = await raise("P441 <second>");
    const { htmlBody, textBody } = await lastMail(r.id);
    expect(htmlBody).toContain('bgcolor="#1f0a4d"');
    expect(htmlBody).toContain('bgcolor="#e1061a"');
    expect(htmlBody).toContain("P441 &lt;second&gt;</p>");
    expect(htmlBody).toContain("Stage 1 of 4: Received");
    // The plain text beside it says as much.
    expect(textBody).toMatch(/Subject: P441 <second>\n[\s\S]*Raised on: \S/);

    const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
    await updateRequest(r.id, { statusId: resolved.id, resolution: "Done." }, tech, { freeMove: true, acknowledged: true });
    expect((await lastMail(r.id)).htmlBody).toContain("Stage 3 of 4: Resolved");
  });

  it("refuses colours that cannot be read, and keeps the ones it had", async () => {
    const kept = await getSetting("mailLook");
    expect(await save({ mailOwn: "on", mailMain: "#ffee00", mailMark: "#e1061a" })).toMatchObject({ fieldErrors: { mailMain: [expect.stringContaining("Too light")] } });
    expect(await save({ mailOwn: "on", mailMain: "#1f0a4d;x", mailMark: "" })).toMatchObject({ fieldErrors: { mailMain: ["Pick a colour."], mailMark: ["Pick a colour."] } });
    expect(await getSetting("mailLook")).toEqual(kept);
  });
});