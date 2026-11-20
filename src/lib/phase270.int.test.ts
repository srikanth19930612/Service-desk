// Phase 270: reminders when a change's or a release's Next review on comes, on real records: sent
// at the review time (or the rule's hours before), once per date and again for a new one, to the
// roles picked on the rule, built-in and custom, but not to people whose roles hide the Review
// stage; not for closed or trashed records; stamped while the rule is off, so no old news later;
// the record's "updated" time untouched; dates in each reader's own zone, with the stage's link.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createRelease } from "@/lib/releases/service";
import { sendReviewReminders } from "@/lib/review-reminders";
import { formatDateTimeFor } from "@/lib/time";

const MARK = "@p270.int.test";
const P = "INTP270 ";
const EVENTS = ["change.review.due", "release.review.due"];
const ROLE_KEYS = ["role_intp270_lead", "role_intp270_blind", "role_intp270_qa"];
const HOUR = 3_600_000;
const T = new Date("2032-03-10T10:00:00Z");
const at = (ms: number) => new Date(T.getTime() + ms);
const R = at(60 * 24 * HOUR);
const atR = (ms: number) => new Date(R.getTime() + ms);
const ids: Record<string, string> = {};
const records: Record<string, { id: string; number: number }> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown; leadDays: number | null }[] = [];

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const cids = (await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...cids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...rids, ...cids] } } });
  await db.release.deleteMany({ where: { id: { in: rids } } });
  await db.change.deleteMany({ where: { id: { in: cids } } });
  await db.stageRole.deleteMany({ where: { key: { in: ROLE_KEYS } } });
  await db.cab.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const setRule = (event: string, extra: { enabled?: boolean; recipients?: string[]; leadDays?: number | null } = {}) => {
  const key = event.split(".")[0];
  const data = { enabled: true, subject: `{{${key}.ref}} ${event} {{${key}.reviewAt}}`, body: `{{${key}.title}}`, leadDays: null, ...extra };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
/** One person's reminders about one record. */
const mails = (entityId: string, who: string, event: string) =>
  db.emailMessage.findMany({ where: { entityId, toAddresses: { has: `${who}${MARK}` }, subject: { contains: ` ${event} ` } }, select: { subject: true, textBody: true } });
const count = async (entityId: string, who: string, event: string) => (await mails(entityId, who, event)).length;

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients, leadDays: r.leadDays }));
  await cleanup();
  for (const name of ["owner", "reviewer", "lead", "blind", "cabber", "manager", "relreviewer", "qa"]) {
    ids[name] = (await db.user.create({ data: { email: `${name}${MARK}`, name: `P270 ${name}`, userType: "TECHNICIAN", ...(name === "relreviewer" ? { timeZone: "America/New_York" } : {}) } })).id;
  }
  // Custom roles: a change role showing the Review stage, one showing only Planning, and a release
  // role showing only Development.
  const role = (module: "CHANGE" | "RELEASE", key: string, permissions: object) =>
    db.stageRole.create({ data: { module, key, name: `${P}${key}`, playedBy: "TECHNICIANS", permissions } });
  const lead = await role("CHANGE", "role_intp270_lead", { review: { view: true } });
  const blind = await role("CHANGE", "role_intp270_blind", { planning: { view: true } });
  const qa = await role("RELEASE", "role_intp270_qa", { development: { view: true } });

  const actor = { id: ids.owner, name: "P270 owner", type: "user" as const };
  const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  for (const name of ["Mail relay", "Closed", "Trashed", "Quiet"]) {
    const { change } = await createChange({ title: `${P}${name}`, workflowId, ownerId: ids.owner }, actor, { canChooseWorkflow: true });
    records[name] = { id: change.id, number: change.number };
  }
  // A CAB of one member on the change.
  const cab = await db.cab.create({ data: { name: `${P}Board`, members: { create: { userId: ids.cabber } } } });
  await db.change.update({ where: { id: records["Mail relay"].id }, data: { reviewerId: ids.reviewer, nextReviewAt: T, cabId: cab.id } });
  await db.changeRoleHolder.createMany({
    data: [
      { changeId: records["Mail relay"].id, roleId: lead.id, userId: ids.lead },
      { changeId: records["Mail relay"].id, roleId: blind.id, userId: ids.blind },
    ],
  });
  await db.change.update({ where: { id: records.Closed.id }, data: { nextReviewAt: T, completedAt: at(-48 * HOUR) } });
  await db.change.update({ where: { id: records.Trashed.id }, data: { nextReviewAt: T, isDeleted: true } });
  await db.change.update({ where: { id: records.Quiet.id }, data: { nextReviewAt: at(30 * 24 * HOUR) } });

  const r = await createRelease({ title: `${P}Billing 5`, managerId: ids.manager }, actor);
  records.Billing = { id: r.id, number: r.number };
  // Well after every run of the change tests, which also look at releases.
  await db.release.update({ where: { id: r.id }, data: { reviewerId: ids.relreviewer, nextReviewAt: R } });
  await db.releaseRoleHolder.create({ data: { releaseId: r.id, roleId: qa.id, userId: ids.qa } });
});

afterAll(async () => {
  for (const e of EVENTS) {
    const s = saved.find((x) => x.event === e);
    if (s) await db.notificationTemplate.update({ where: { event: e }, data: { ...s, recipients: s.recipients ?? undefined } });
    else await db.notificationTemplate.deleteMany({ where: { event: e } });
  }
  await cleanup();
  await db.$disconnect();
});

describe("change review reminders", () => {
  it("come at the review time, once, to the picked roles that show Review, and again for a new date", async () => {
    await setRule("change.review.due", { recipients: ["owner", "reviewer", "cab", "role_intp270_lead", "role_intp270_blind"] });
    const c = records["Mail relay"].id;
    const before = (await db.change.findUniqueOrThrow({ where: { id: c } })).updatedAt;
    await sendReviewReminders(at(-60_000));
    expect(await count(c, "owner", "change.review.due")).toBe(0);

    await sendReviewReminders(T);
    expect(await count(c, "owner", "change.review.due")).toBe(1);
    expect(await count(c, "reviewer", "change.review.due")).toBe(1);
    expect(await count(c, "lead", "change.review.due")).toBe(1);
    expect(await count(c, "cabber", "change.review.due")).toBe(1);
    // Their role hides the Review stage.
    expect(await count(c, "blind", "change.review.due")).toBe(0);
    const after = await db.change.findUniqueOrThrow({ where: { id: c } });
    expect(after.reviewSentFor).toEqual(T);
    // The stamp leaves the change's "updated" time alone.
    expect(after.updatedAt).toEqual(before);

    await sendReviewReminders(at(15 * 60_000));
    expect(await count(c, "owner", "change.review.due")).toBe(1);

    // A new review date reminds again, when it comes.
    await db.change.update({ where: { id: c }, data: { nextReviewAt: at(48 * HOUR) } });
    await sendReviewReminders(at(47 * HOUR));
    expect(await count(c, "owner", "change.review.due")).toBe(1);
    await sendReviewReminders(at(48 * HOUR));
    expect(await count(c, "owner", "change.review.due")).toBe(2);
  });

  it("leave closed (or cancelled) and trashed changes alone", async () => {
    await setRule("change.review.due", { recipients: ["owner"] });
    await sendReviewReminders(at(HOUR));
    for (const name of ["Closed", "Trashed"]) {
      expect(await count(records[name].id, "owner", "change.review.due")).toBe(0);
      expect((await db.change.findUniqueOrThrow({ where: { id: records[name].id } })).reviewSentFor).toBeNull();
    }
  });

  it("stamp the date while the rule is off, so switching it on sends no old news", async () => {
    const c = records.Quiet.id;
    const when = at(30 * 24 * HOUR);
    await setRule("change.review.due", { enabled: false, recipients: ["owner"] });
    await sendReviewReminders(when);
    expect((await db.change.findUniqueOrThrow({ where: { id: c } })).reviewSentFor).toEqual(when);
    await setRule("change.review.due", { recipients: ["owner"] });
    await sendReviewReminders(new Date(when.getTime() + HOUR));
    expect(await count(c, "owner", "change.review.due")).toBe(0);
  });
});

describe("release review reminders", () => {
  it("come the rule's hours before, to the release roles that show Review, in each reader's zone, with the stage's link", async () => {
    await setRule("release.review.due", { recipients: ["reviewer", "manager", "role_intp270_qa"], leadDays: 24 });
    const r = records.Billing;
    await sendReviewReminders(atR(-25 * HOUR));
    expect(await count(r.id, "relreviewer", "release.review.due")).toBe(0);

    await sendReviewReminders(atR(-23 * HOUR));
    expect(await count(r.id, "manager", "release.review.due")).toBe(1);
    // Their release role shows Development only.
    expect(await count(r.id, "qa", "release.review.due")).toBe(0);
    const [mail] = await mails(r.id, "relreviewer", "release.review.due");
    expect(mail.subject).toContain(formatDateTimeFor({ timeZone: "America/New_York", dateTimeFormat: null }, R));
    expect(mail.textBody).toContain(`${P}Billing 5`);
    expect(mail.textBody).toContain(`/releases/${r.number}?tab=stages#stage-review`);
  });
});
