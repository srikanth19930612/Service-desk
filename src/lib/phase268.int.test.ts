// Phase 268: the stages' own schedules on the release and change calendars, on real records: a stage
// inside the period and one spanning its start, not one ending exactly where it begins; a stage with
// only actual dates drawn as actual; one with nothing set absent; a trashed record's stages absent; the
// site filter by the record's site; only records the person may see; and only the stages their release
// roles show them, as the Stages tab.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createRelease } from "@/lib/releases/service";
import { changeStageBars, releaseStageBars } from "@/lib/stage-calendar";

const MARK = "@p268.int.test";
const P = "INTP268 ";
const ist = (s: string) => new Date(`${s}:00+05:30`);
// September 2031 in Kolkata.
const FROM = ist("2031-09-01T00:00");
const TO = ist("2031-10-01T00:00");
const ids = { admin: "", outsider: "", qa: "", site1: "", site2: "", role: "" };
const viewer = (id: string, module: "releases" | "changes", scope: "ALL" | "OWN") => ({ id, siteId: null, siteIds: [], groupIds: [], grants: [{ module, action: "view", scope } as Grant] });

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const cids = (await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...cids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...rids, ...cids] } } });
  await db.release.deleteMany({ where: { id: { in: rids } } });
  await db.stageRole.deleteMany({ where: { key: "role_intp268_qa" } });
  await db.change.deleteMany({ where: { id: { in: cids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.user.create({ data: { email: `admin${MARK}`, name: "P268 Admin", userType: "TECHNICIAN" } });
  ids.admin = admin.id;
  ids.outsider = (await db.user.create({ data: { email: `outsider${MARK}`, name: "P268 Outsider", userType: "TECHNICIAN" } })).id;
  ids.qa = (await db.user.create({ data: { email: `qa${MARK}`, name: "P268 QA", userType: "TECHNICIAN" } })).id;
  // A release role showing Development and Review only (not Testing).
  ids.role = (
    await db.stageRole.create({ data: { module: "RELEASE", key: "role_intp268_qa", name: `${P}QA lead`, playedBy: "TECHNICIANS", permissions: { development: { view: true }, review: { view: true } } } })
  ).id;
  ids.site1 = (await db.site.create({ data: { name: `${P}Pune` } })).id;
  ids.site2 = (await db.site.create({ data: { name: `${P}Delhi` } })).id;
  const actor = { id: admin.id, name: admin.name, type: "user" as const };

  const release = async (title: string, data: { siteId: string; isDeleted?: boolean }) => {
    const r = await createRelease({ title: `${P}${title}`, managerId: admin.id }, actor);
    await db.release.update({ where: { id: r.id }, data });
    return r.id;
  };
  const r1 = await release("Billing 4", { siteId: ids.site1 });
  const r2 = await release("Trashed", { siteId: ids.site1, isDeleted: true });
  const r3 = await release("Portal 2", { siteId: ids.site2 });
  await db.releaseRoleHolder.create({ data: { releaseId: r1, roleId: ids.role, userId: ids.qa } });
  const rs = (releaseId: string, stage: string, d: { scheduledStart?: string; scheduledEnd?: string; actualStart?: string; actualEnd?: string }) =>
    db.releaseStageSchedule.create({ data: { releaseId, stage, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, ist(v)])) } });
  await rs(r1, "testing", { scheduledStart: "2031-09-10T09:00", scheduledEnd: "2031-09-12T18:00" });
  await rs(r1, "development", { scheduledStart: "2031-08-28T09:00", scheduledEnd: "2031-09-03T18:00" });
  await rs(r1, "deployment", { scheduledStart: "2031-08-30T09:00", scheduledEnd: "2031-09-01T00:00" });
  await rs(r1, "review", { actualStart: "2031-09-20T10:00", actualEnd: "2031-09-20T12:00" });
  await rs(r1, "training", {});
  await rs(r2, "testing", { scheduledStart: "2031-09-10T09:00", scheduledEnd: "2031-09-12T18:00" });
  await rs(r3, "uat", { scheduledStart: "2031-09-15T09:00", scheduledEnd: "2031-09-16T18:00" });

  const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const change = async (title: string, data: { siteId: string; isDeleted?: boolean }) => {
    const { change: c } = await createChange({ title: `${P}${title}`, workflowId, ownerId: admin.id }, actor, { canChooseWorkflow: true });
    await db.change.update({ where: { id: c.id }, data });
    return c.id;
  };
  const c1 = await change("Mail relay", { siteId: ids.site1 });
  const c2 = await change("Trashed", { siteId: ids.site1, isDeleted: true });
  const cs = (changeId: string, stage: string, d: { scheduledStart?: string; scheduledEnd?: string; actualStart?: string; actualEnd?: string }) =>
    db.changeStageSchedule.create({ data: { changeId, stage, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, ist(v)])) } });
  await cs(c1, "uat", { scheduledStart: "2031-09-08T09:00", scheduledEnd: "2031-09-09T18:00" });
  await cs(c1, "release", { actualStart: "2031-09-11T22:00", actualEnd: "2031-09-12T01:00" });
  await cs(c2, "uat", { scheduledStart: "2031-09-08T09:00", scheduledEnd: "2031-09-09T18:00" });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const releaseBars = async (userId: string, scope: "ALL" | "OWN", filters: { siteId?: string } = {}) =>
  (await releaseStageBars(viewer(userId, "releases", scope), FROM, TO, filters)).bars
    .filter((b) => b.title.startsWith(P))
    .map((b) => `${b.title.slice(P.length)} ${b.stage}${b.actual ? " (actual)" : ""}`);
const changeBars = async (userId: string, scope: "ALL" | "OWN") =>
  (await changeStageBars(viewer(userId, "changes", scope), FROM, TO)).bars
    .filter((b) => b.title.startsWith(P))
    .map((b) => `${b.title.slice(P.length)} ${b.stage}${b.actual ? " (actual)" : ""}`);

describe("release stage schedules on the calendar", () => {
  it("draw the stages in the period in time order, the actual-only one as actual", async () => {
    expect(await releaseBars(ids.admin, "ALL")).toEqual(["Billing 4 development", "Billing 4 testing", "Portal 2 uat", "Billing 4 review (actual)"]);
  });

  it("keep to the site, and to the releases the person may see", async () => {
    expect(await releaseBars(ids.admin, "ALL", { siteId: ids.site2 })).toEqual(["Portal 2 uat"]);
    expect(await releaseBars(ids.outsider, "OWN")).toEqual([]);
  });

  it("leave out the stages a person's release roles hide, as the Stages tab does", async () => {
    // Holding a role on Billing 4 that shows Development and Review: its Testing is hidden; Portal 2 is as for anyone.
    expect(await releaseBars(ids.qa, "ALL")).toEqual(["Billing 4 development", "Portal 2 uat", "Billing 4 review (actual)"]);
  });

  it("carry the schedule for the card and link to the stage", async () => {
    const { bars } = await releaseStageBars(viewer(ids.admin, "releases", "ALL"), FROM, TO);
    const review = bars.find((b) => b.title === `${P}Billing 4` && b.stage === "review")!;
    expect(review).toMatchObject({ module: "release", stageLabel: "Review", actual: true, start: ist("2031-09-20T10:00"), end: ist("2031-09-20T12:00") });
    expect(review.schedule).toEqual({ scheduledStart: null, scheduledEnd: null, actualStart: ist("2031-09-20T10:00"), actualEnd: ist("2031-09-20T12:00") });
  });
});

describe("change stage schedules on the calendar", () => {
  it("draw UAT from its schedule and Release from its actual dates, not a trashed change's", async () => {
    expect(await changeBars(ids.admin, "ALL")).toEqual(["Mail relay uat", "Mail relay release (actual)"]);
    expect(await changeBars(ids.outsider, "OWN")).toEqual([]);
  });
});
