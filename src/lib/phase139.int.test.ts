// Phase 139: a problem's Associations. A problem names at most one release that caused it: set
// from the problem, the new one replaces the old; from a release page, it is refused. Changes
// attached and detached from the problem leave history on both ends.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, linkProblem, unlinkProblem } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createProblem } from "@/lib/problems/service";
import { linkReleaseProblem } from "@/lib/record-links";
import { createRelease, ReleaseError, type ReleaseActor } from "@/lib/releases/service";

const MARK = "@p139.int.test";
const P = "INTP139 ";
let actor: ReleaseActor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...releases, ...changes, ...problems].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `actor${MARK}`, name: "P139 actor", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const history = (entityId: string, action: string) => db.auditLog.count({ where: { entityId, action } });

describe("a problem's associations", () => {
  it("keep one release that caused the problem: replaced from the problem, refused from a release", async () => {
    const problem = await createProblem({ title: `${P}Crash after deploy` }, actor);
    const first = await createRelease({ title: `${P}First` }, actor);
    const second = await createRelease({ title: `${P}Second` }, actor);
    await linkReleaseProblem(first.id, problem.id, "CAUSED", actor);

    // From the second release's page: refused, the first release is left alone.
    const refused = await linkReleaseProblem(second.id, problem.id, "CAUSED", actor).catch((e) => e);
    expect(refused).toBeInstanceOf(ReleaseError);
    expect(refused.fieldErrors.problem[0]).toMatch(/is marked as caused by/);
    expect(await db.releaseProblemLink.count({ where: { problemId: problem.id } })).toBe(1);

    // From the problem: the second takes the first one's place, with history on both releases.
    await linkReleaseProblem(second.id, problem.id, "CAUSED", actor, { replaceCause: true });
    const links = await db.releaseProblemLink.findMany({ where: { problemId: problem.id } });
    expect(links).toEqual([expect.objectContaining({ releaseId: second.id, kind: "CAUSED" })]);
    expect(await history(first.id, "release.problem_unlinked")).toBe(1);
    expect(await history(second.id, "release.problem_linked")).toBe(1);

    // Releases the problem started are not limited.
    await linkReleaseProblem(first.id, problem.id, "INITIATED", actor);
    const third = await createRelease({ title: `${P}Third` }, actor);
    await linkReleaseProblem(third.id, problem.id, "INITIATED", actor);
    expect(await db.releaseProblemLink.count({ where: { problemId: problem.id, kind: "INITIATED" } })).toBe(2);
    expect(await db.releaseProblemLink.count({ where: { problemId: problem.id, kind: "CAUSED" } })).toBe(1);
  });

  it("attach and detach changes with history on the problem", async () => {
    const problem = await createProblem({ title: `${P}Slow VPN` }, actor);
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Replace gateway`, workflowId: standard }, actor, { canChooseWorkflow: true });
    await linkProblem(change.id, problem.id, actor);
    expect(await history(problem.id, "problem.change_linked")).toBe(1);
    await unlinkProblem(change.id, problem.id, actor);
    expect(await db.changeProblemLink.count({ where: { problemId: problem.id } })).toBe(0);
    expect(await history(problem.id, "problem.change_unlinked")).toBe(1);
  });
});
