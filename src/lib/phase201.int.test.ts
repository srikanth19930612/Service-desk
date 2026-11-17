// Phase 201: a release's Impact details and Checklist, as the reference's Planning has them: saved
// with the history, each Planning section naming who last changed it (on changes too), a release
// template filling them, the Planning stage's closure rule asking for them, and Copy release.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, updateChange } from "@/lib/changes/service";
import { copyReleaseParts, releaseCopySource } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { planUpdates } from "@/lib/plan-updates";
import { readCopyParts } from "@/lib/releases/copy-parts";
import { advanceRelease, createRelease, updateRelease } from "@/lib/releases/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p201.int.test";
const P = "INTP201 ";
const u = {} as Record<"ann" | "bob", { id: string; name: string; email: string }>;
const actor = (n: "ann" | "bob") => ({ id: u[n].id, name: u[n].name, type: "user" as const });
const tech = (n: "ann" | "bob") => ({ id: u[n].id, email: u[n].email, name: u[n].name, userType: "TECHNICIAN" as const, siteId: null, siteIds: [], groupIds: [], grants: [{ module: "releases", action: "view", scope: "ALL" as const }] });
let savedRules: Awaited<ReturnType<typeof getSetting<"closureRules">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...releases, ...changes].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((x) => x.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.releaseTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((x) => x.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((x) => x.id) } } });
}

beforeAll(async () => {
  await cleanup();
  savedRules = await getSetting("closureRules");
  for (const n of ["ann", "bob"] as const) {
    const x = await db.user.create({ data: { email: `${n}${MARK}`, name: `P201 ${n}`, userType: "TECHNICIAN" } });
    u[n] = { id: x.id, name: x.name, email: x.email };
  }
});

afterAll(async () => {
  await saveSetting("closureRules", savedRules);
  await cleanup();
  await db.$disconnect();
});

describe("a release's Planning", () => {
  it("saves Impact details and the Checklist with the history, each section naming who last changed it", async () => {
    const r = await createRelease({ title: `${P}Directory upgrade` }, actor("ann"));
    expect(await planUpdates("release", r.id)).toEqual({});
    await updateRelease(r.id, { impactDetails: "Sign-in is slow for an hour.", rolloutPlan: "Wave 1, then wave 2." }, actor("ann"));
    await new Promise((res) => setTimeout(res, 20));
    await updateRelease(r.id, { checklist: "Backups checked." }, actor("bob"));
    const row = await db.release.findUniqueOrThrow({ where: { id: r.id } });
    expect([row.impactDetails, row.checklist]).toEqual(["Sign-in is slow for an hour.", "Backups checked."]);
    const log = await db.auditLog.findMany({ where: { entityType: "Release", entityId: r.id, action: "release.updated" }, orderBy: { createdAt: "asc" } });
    const labels = log.flatMap((l) => ((l.changes as { changes: { label: string }[] }).changes ?? []).map((c) => c.label));
    expect(labels).toEqual(["Impact details", "Rollout plan", "Checklist"]);
    // Only the edit that changed a field counts for it; an untouched field has no line.
    let ups = await planUpdates("release", r.id);
    expect(ups.impactDetails?.by).toBe("P201 ann");
    expect(ups.rolloutPlan?.by).toBe("P201 ann");
    expect(ups.checklist?.by).toBe("P201 bob");
    expect(ups.backoutPlan).toBeUndefined();
    expect(ups.checklist!.at.getTime()).toBeGreaterThan(ups.impactDetails!.at.getTime());
    // The newest edit of a field wins; a save that changes nothing writes nothing.
    await updateRelease(r.id, { impactDetails: "Sign-in is slow for two hours." }, actor("bob"));
    await updateRelease(r.id, { checklist: "Backups checked." }, actor("ann"));
    ups = await planUpdates("release", r.id);
    expect(ups.impactDetails?.by).toBe("P201 bob");
    expect(ups.checklist?.by).toBe("P201 bob");
    expect(ups.rolloutPlan?.by).toBe("P201 ann");
  });

  it("names the service desk for a change made by the system", async () => {
    const r = await createRelease({ title: `${P}Patch window` }, actor("ann"));
    await updateRelease(r.id, { backoutPlan: "Restore the snapshot." }, { id: null, name: null, type: "system" } as never);
    expect((await planUpdates("release", r.id)).backoutPlan?.by).toBe("System");
  });
});

describe("a change's Planning", () => {
  it("names who last changed each section too", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Rotate keys`, workflowId: standard }, actor("ann"), { canChooseWorkflow: true });
    await updateChange(change.id, { impactDetails: "VPN users reconnect.", checklist: "Old keys revoked." }, actor("bob"));
    const ups = await planUpdates("change", change.id);
    expect([ups.impactDetails?.by, ups.checklist?.by, ups.rolloutPlan]).toEqual(["P201 bob", "P201 bob", undefined]);
  });
});

describe("a release template", () => {
  it("fills Impact details and the Checklist, which show no line until someone changes them", async () => {
    const t = await db.releaseTemplate.create({ data: { name: `${P}Monthly patch`, defaults: { impactDetails: "Servers restart.", checklist: "Snapshots taken." } } });
    const r = await createRelease({ title: `${P}November patch` }, actor("ann"), { templateId: t.id });
    const row = await db.release.findUniqueOrThrow({ where: { id: r.id } });
    expect([row.impactDetails, row.checklist]).toEqual(["Servers restart.", "Snapshots taken."]);
    expect(await planUpdates("release", r.id)).toEqual({});
  });
});

describe("the Planning stage's closure rule", () => {
  it("can ask for the Checklist before the release leaves Planning", async () => {
    await saveSetting("closureRules", { ...savedRules, release: { ...savedRules.release, planning: { fields: ["checklist", "impactDetails"], tasksDone: false, approvalsApproved: false } } });
    const r = await createRelease({ title: `${P}Storage release` }, actor("ann"));
    await advanceRelease(r.id, null, actor("ann"));
    await expect(advanceRelease(r.id, null, actor("ann"))).rejects.toThrow("Fill in Impact details, Checklist before leaving Planning.");
    await updateRelease(r.id, { impactDetails: "None.", checklist: "Done." }, actor("ann"));
    await advanceRelease(r.id, null, actor("ann"));
    expect((await db.release.findUniqueOrThrow({ where: { id: r.id } })).stage).toBe("development");
    await saveSetting("closureRules", savedRules);
  });
});

describe("Copy release", () => {
  it("brings Impact details and the Checklist only when ticked", async () => {
    const r = await createRelease({ title: `${P}Mail upgrade` }, actor("ann"));
    await updateRelease(r.id, { impactDetails: "Mail is slow.", checklist: "Queues empty.", rolloutPlan: "One site at a time." }, actor("ann"));
    const source = (await releaseCopySource(tech("ann"), r.id))!;
    const copy = await createRelease({ title: `${P}Mail upgrade (copy)` }, actor("ann"));
    await copyReleaseParts(source, copy, readCopyParts(["checklist", "rollout"]), [], actor("ann"));
    const row = await db.release.findUniqueOrThrow({ where: { id: copy.id } });
    expect([row.impactDetails, row.checklist, row.rolloutPlan]).toEqual([null, "Queues empty.", "One site at a time."]);
  });
});
