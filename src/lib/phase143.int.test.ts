// Phase 143: the workflow execution view reads a release's path back from its history: the stages
// it has been in and the statuses it has had there, with every stage's statuses listed.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { advanceRelease, createRelease, setReleaseStatus, type ReleaseActor } from "@/lib/releases/service";
import { RELEASE_STAGES } from "@/lib/releases/stages";
import { workflowExecution } from "@/lib/workflow-execution";
import { statusKey } from "@/lib/workflow-path";

const MARK = "@p143.int.test";
const P = "INTP143 ";
let actor: ReleaseActor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: releases.map((r) => r.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: releases.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `actor${MARK}`, name: "P143 actor", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("workflow execution", () => {
  it("lists every stage with its statuses and follows the release's path", async () => {
    const release = await createRelease({ title: `${P}Mail upgrade` }, actor);
    const other = await db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", stage: "submission", isSystem: false, systemKey: null } });
    await setReleaseStatus(release.id, other.id, null, actor);
    await advanceRelease(release.id, null, actor);
    const now = await db.release.findUniqueOrThrow({ where: { id: release.id }, include: { status: true } });
    expect(now.stage).toBe("planning");

    const stages = RELEASE_STAGES.map((s) => ({ key: s.key, label: s.label }));
    const { stages: withStatuses, path } = await workflowExecution("RELEASE", release.id, stages, { stage: now.stage, status: now.status.name });
    expect(withStatuses.map((s) => s.key)).toEqual(stages.map((s) => s.key));
    expect(withStatuses.every((s) => s.statuses.length > 0)).toBe(true);

    const defaultName = (stage: string) => db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", systemKey: `${stage}.default` } }).then((s) => s.name);
    expect([...path.stages].sort()).toEqual(["planning", "submission"]);
    expect(path.statuses.has(statusKey("submission", await defaultName("submission")))).toBe(true);
    expect(path.statuses.has(statusKey("submission", other.name))).toBe(true);
    expect(path.statuses.has(statusKey("planning", now.status.name))).toBe(true);
    expect(path.stages.has("testing")).toBe(false);
  });
});
