// Phase 45: solution configuration (prefix, starting number, switches) and solution comments.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { getSetting, saveSetting, SETTINGS } from "@/lib/settings";
import { addSolutionComment, deleteSolutionComment, editSolutionComment, setSolutionCommentShown, solutionCommentCounts, solutionCommentsFor, SolutionCommentError } from "@/lib/solutions/comments";
import { createSolution, nextSolutionNumber, restoreVersion, setSolutionStart, solutionRef } from "@/lib/solutions/service";

const MARK = "@p45.int.test";
const P = "INTP45 ";
let original: Awaited<ReturnType<typeof getSetting<"solutions">>>;
let author: CurrentUser;
let approver: CurrentUser;
let outsider: CurrentUser;
let requester: CurrentUser;
let other: CurrentUser;

const person = (id: string, name: string, userType: "TECHNICIAN" | "REQUESTER", grants: CurrentUser["grants"], groupIds: string[] = []): CurrentUser => ({
  id,
  email: `${name.toLowerCase().replace(/\s+/g, "")}${MARK}`,
  name,
  userType,
  siteId: null,
  siteIds: [],
  groupIds,
  grants,
});

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const sols = await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: sols.map((s) => s.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: sols.map((s) => s.id) } } });
  await db.solution.deleteMany({ where: { id: { in: sols.map((s) => s.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  original = await getSetting("solutions");
  const mk = async (name: string, userType: "TECHNICIAN" | "REQUESTER") => (await db.user.create({ data: { email: `${name.toLowerCase().replace(/\s+/g, "")}${MARK}`, name, userType } })).id;
  const tech = [{ module: "solutions", action: "view", scope: "ALL" as const }, { module: "solutions", action: "edit", scope: "ALL" as const }];
  const group = await db.technicianGroup.create({ data: { name: `${P}Writers` } });
  author = person(await mk("P45 Author", "TECHNICIAN"), "P45 Author", "TECHNICIAN", tech, [group.id]);
  // Rules only reach people who can open the solution: the author holds the Technician role.
  await db.userRole.create({ data: { userId: author.id, roleId: (await db.role.findUniqueOrThrow({ where: { name: "Technician" } })).id } });
  approver = person(await mk("P45 Approver", "TECHNICIAN"), "P45 Approver", "TECHNICIAN", [...tech, { module: "solutions", action: "approve", scope: "ALL" }]);
  outsider = person(await mk("P45 Outsider", "TECHNICIAN"), "P45 Outsider", "TECHNICIAN", tech);
  requester = person(await mk("P45 Requester", "REQUESTER"), "P45 Requester", "REQUESTER", []);
  other = person(await mk("P45 Other", "REQUESTER"), "P45 Other", "REQUESTER", []);
  // Shared with the author's group only: the outsider (no group) may not see it.
  ids.shared = (await createSolution({ title: `${P}Reset the VPN client`, content: "Reinstall the client.", isPublic: true }, { id: author.id, name: author.name, type: "user" }, { submit: true, canApprove: true, sharedGroupIds: [group.id] })).id;
  ids.internal = (await createSolution({ title: `${P}Internal runbook`, content: "Only for us.", isPublic: false }, { id: author.id, name: author.name, type: "user" }, { submit: true, canApprove: true })).id;
});

const ids: Record<string, string> = {};

afterAll(async () => {
  await saveSetting("solutions", original);
  await cleanup();
  await db.$disconnect();
});

describe("solution configuration", () => {
  it("validates the prefix and builds references with it", () => {
    const schema = SETTINGS.solutions;
    expect(schema.safeParse({ ...original, prefix: "KB-" }).success).toBe(true);
    expect(schema.safeParse({ ...original, prefix: "KB" }).success).toBe(true);
    expect(schema.safeParse({ ...original, prefix: "K B" }).success).toBe(false);
    expect(schema.safeParse({ ...original, prefix: "<b>" }).success).toBe(false);
    expect(solutionRef(4, "KB-")).toBe("KB-4");
  });

  it("only moves the starting number forward", async () => {
    const next = await nextSolutionNumber();
    expect(await setSolutionStart(1)).toBe(next);
    expect(await nextSolutionNumber()).toBe(next);
    expect(await setSolutionStart(next + 3)).toBe(next + 3);
    const s = await createSolution({ title: `${P}Numbered`, content: "x" }, { id: author.id, name: author.name, type: "user" });
    expect(s.number).toBe(next + 3);
    expect(await nextSolutionNumber()).toBe(next + 4);
  });

  it("keeps no versions while versioning is off, and refuses restoring one", async () => {
    await saveSetting("solutions", { ...original, versioning: false });
    const s = await createSolution({ title: `${P}Unversioned`, content: "v1" }, { id: approver.id, name: approver.name, type: "user" }, { submit: true, canApprove: true });
    expect(await db.solutionRevision.count({ where: { solutionId: s.id } })).toBe(0);
    await expect(restoreVersion(s.id, 1, { id: approver.id, name: approver.name, type: "user" }, { canApprove: true })).rejects.toThrow(/versioning is switched off/);
    await saveSetting("solutions", original);
  });
});

describe("solution comments", () => {
  it("keep desk-only comments from requesters and follow who may see the solution", async () => {
    await saveSetting("solutions", { ...original, requesterComments: true, portalSearch: true });
    const id = ids.shared;
    await expect(addSolutionComment(id, outsider, "console", { body: "x", showToRequester: false })).rejects.toBeInstanceOf(SolutionCommentError);
    const desk = await addSolutionComment(id, approver, "console", { body: "Works on 4.2 too.", showToRequester: false });
    const shown = await addSolutionComment(id, approver, "console", { body: "Restart after reinstalling.", showToRequester: true });
    // A requester's comment stays with the desk, and a reply to a reply joins the same comment.
    const asked = await addSolutionComment(id, requester, "portal", { body: "Do I need admin rights?", showToRequester: true });
    expect(asked.showToRequester).toBe(false);
    const answer = await addSolutionComment(id, author, "console", { body: "No.", showToRequester: true }, asked.id);
    const more = await addSolutionComment(id, approver, "console", { body: "Unless the old one is stuck.", showToRequester: true }, answer.id);
    expect((await db.solutionComment.findUniqueOrThrow({ where: { id: more.id } })).parentId).toBe(asked.id);

    expect((await solutionCommentsFor(id, approver, "console")).map((c) => c.body)).toEqual(["Works on 4.2 too.", "Restart after reinstalling.", "Do I need admin rights?"]);
    expect((await solutionCommentsFor(id, approver, "console", "private")).map((c) => c.body)).toEqual(["Works on 4.2 too.", "Do I need admin rights?"]);
    const mine = await solutionCommentsFor(id, requester, "portal");
    expect(mine.map((c) => c.body)).toEqual(["Restart after reinstalling.", "Do I need admin rights?"]);
    expect(mine[1].replies.map((r) => r.body)).toEqual(["No.", "Unless the old one is stuck."]);
    expect((await solutionCommentsFor(id, other, "portal")).map((c) => c.body)).toEqual(["Restart after reinstalling."]);
    // Requesters cannot comment on internal articles.
    await expect(addSolutionComment(ids.internal, requester, "portal", { body: "x", showToRequester: false })).rejects.toBeInstanceOf(SolutionCommentError);
    // The author hears of comments from others.
    expect(await db.emailMessage.count({ where: { entityType: "Solution", entityId: id, toAddresses: { has: `p45author${MARK}` } } })).toBeGreaterThanOrEqual(3);
    expect((await solutionCommentCounts([id])).get(id)).toBe(5);
    expect(desk.showToRequester).toBe(false);
    expect(shown.showToRequester).toBe(true);
  });

  it("let authors and approvers change comments, and honour the requester switch", async () => {
    const id = ids.shared;
    const c = await addSolutionComment(id, requester, "portal", { body: "Thanks!", showToRequester: false });
    await expect(editSolutionComment(c.id, other, "portal", { body: "Hijacked", showToRequester: false })).rejects.toBeInstanceOf(SolutionCommentError);
    await editSolutionComment(c.id, requester, "portal", { body: "Thanks, it worked.", showToRequester: true });
    expect(await db.solutionComment.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ body: "Thanks, it worked.", showToRequester: false });
    await expect(setSolutionCommentShown(c.id, requester, "portal", true)).rejects.toBeInstanceOf(SolutionCommentError);
    await setSolutionCommentShown(c.id, approver, "console", true);
    expect((await solutionCommentsFor(id, other, "portal")).map((x) => x.body)).toContain("Thanks, it worked.");

    await saveSetting("solutions", { ...original, requesterComments: false, portalSearch: true });
    await expect(addSolutionComment(id, requester, "portal", { body: "More", showToRequester: false })).rejects.toThrow(/switched off/);
    await expect(editSolutionComment(c.id, requester, "portal", { body: "Changed", showToRequester: false })).rejects.toThrow(/switched off/);
    // Technicians still comment, and approvers moderate.
    await addSolutionComment(id, author, "console", { body: "Noted.", showToRequester: false });
    await deleteSolutionComment(c.id, approver, "console");
    expect(await db.solutionComment.count({ where: { id: c.id } })).toBe(0);
    await expect(deleteSolutionComment((await addSolutionComment(id, approver, "console", { body: "Mine", showToRequester: false })).id, author, "console")).rejects.toBeInstanceOf(SolutionCommentError);
    await saveSetting("solutions", original);
  });
});
