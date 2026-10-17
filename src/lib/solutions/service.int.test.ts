import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createSolution, decideRevision, decideSolution, rateSolution, restoreVersion, searchSolutions, updateSolution, type Actor } from "./service";

const MARK = "@kb.int.test";
let author: Actor;
let approver: Actor;
let voterId: string;

async function cleanup() {
  const sols = await db.solution.findMany({ where: { title: { startsWith: "INTKB " } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Solution", entityId: { in: sols.map((s) => s.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Solution", entityId: { in: sols.map((s) => s.id) } } });
  await db.solution.deleteMany({ where: { id: { in: sols.map((s) => s.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `author${MARK}`, name: "KB Author", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `approver${MARK}`, name: "KB Approver", userType: "TECHNICIAN" } });
  const v = await db.user.create({ data: { email: `voter${MARK}`, name: "KB Voter" } });
  author = { id: a.id, name: a.name, type: "user" };
  approver = { id: b.id, name: b.name, type: "user" };
  voterId = v.id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("knowledge base", () => {
  it("drafts, submits for approval, and publishes", async () => {
    const draft = await createSolution({ title: "INTKB Reset a forgotten VPN token", content: "Open the self-service page and choose reset.", keywords: "vpn, token" }, author);
    expect(draft.status).toBe("DRAFT");
    expect(draft.keywords).toEqual(["vpn", "token"]);
    expect(draft.reviewAt).not.toBeNull();

    const submitted = await updateSolution(draft.id, { title: draft.title, content: draft.content, keywords: "vpn, token", isPublic: true }, author, { submit: true });
    expect(submitted.status).toBe("PENDING_APPROVAL");

    await decideSolution(draft.id, "APPROVED", null, approver);
    const approved = await db.solution.findUniqueOrThrow({ where: { id: draft.id } });
    expect(approved.status).toBe("APPROVED");
    expect(approved.approvedById).toBe(approver.id);
  });

  it("requires a reason to reject", async () => {
    const s = await createSolution({ title: "INTKB Half-baked", content: "TBD" }, author, { submit: true });
    await expect(decideSolution(s.id, "REJECTED", "", approver)).rejects.toMatchObject({ fieldErrors: { comment: expect.any(Array) } });
    await decideSolution(s.id, "REJECTED", "Needs screenshots", approver);
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("REJECTED");
  });

  it("finds articles by words in the content, ranks title matches first, and hides private ones from the portal", async () => {
    await createSolution({ title: "INTKB Printer jams", content: "Remove the tray and check the rollers.", isPublic: true }, author, { submit: true, canApprove: true });
    await createSolution({ title: "INTKB Roller replacement guide", content: "Internal steps for replacing rollers.", isPublic: false }, author, { submit: true, canApprove: true });

    const all = await searchSolutions({ q: "roller" });
    const titles = all.hits.map((h) => h.title).filter((t) => t.startsWith("INTKB"));
    expect(titles[0]).toBe("INTKB Roller replacement guide");
    expect(titles).toContain("INTKB Printer jams");

    const portal = await searchSolutions({ q: "roller", publicOnly: true });
    const portalTitles = portal.hits.map((h) => h.title);
    expect(portalTitles).toContain("INTKB Printer jams");
    expect(portalTitles).not.toContain("INTKB Roller replacement guide");
  });

  it("keeps editing a published article from bypassing approval", async () => {
    const s = await createSolution({ title: "INTKB Shared mailbox access", content: "Ask your manager.", isPublic: true }, author, { submit: true, canApprove: true });
    expect(s.status).toBe("APPROVED");
    const edited = await updateSolution(s.id, { title: s.title, content: "Ask your manager, then raise a request.", isPublic: true }, author);
    // The published text stays live; the edit waits as a revision.
    expect(edited).toMatchObject({ status: "APPROVED", pendingRevision: true });
    const live = await db.solution.findUniqueOrThrow({ where: { id: s.id } });
    expect(live.content).toBe("Ask your manager.");
    expect((await searchSolutions({ q: "mailbox", publicOnly: true })).hits.map((h) => h.id)).toContain(s.id);
    expect((await searchSolutions({ awaitingReview: true, q: "mailbox" })).hits.map((h) => h.id)).toContain(s.id);
  });

  it("numbers approved versions, refines one pending revision, and restores old text", async () => {
    const s = await createSolution({ title: "INTKB Wi-Fi guest access", content: "Line one\nLine two", isPublic: true }, author, { submit: true, canApprove: true });
    const versions = () => db.solutionRevision.findMany({ where: { solutionId: s.id }, orderBy: { createdAt: "asc" } });
    expect((await versions()).map((v) => [v.version, v.status])).toEqual([[1, "APPROVED"]]);

    await updateSolution(s.id, { title: s.title, content: "Line one\nLine 2", isPublic: true }, author);
    await updateSolution(s.id, { title: s.title, content: "Line one\nLine two, revised", isPublic: true }, author);
    const pending = (await versions()).filter((v) => v.status === "PENDING");
    expect(pending).toHaveLength(1);
    expect(pending[0].content).toBe("Line one\nLine two, revised");

    await expect(decideRevision(pending[0].id, "REJECTED", "", approver)).rejects.toThrow(/why/);
    // Two reviewers at once: exactly one decision wins.
    const results = await Promise.allSettled([decideRevision(pending[0].id, "APPROVED", null, approver), decideRevision(pending[0].id, "APPROVED", null, approver)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const live = await db.solution.findUniqueOrThrow({ where: { id: s.id } });
    expect(live.content).toBe("Line one\nLine two, revised");
    expect((await versions()).filter((v) => v.status === "APPROVED").map((v) => v.version)).toEqual([1, 2]);
    expect(await db.emailMessage.count({ where: { entityType: "Solution", entityId: s.id, subject: { contains: "Changes approved" } } })).toBe(1);

    // An approver restoring version 1 publishes it as version 3.
    await restoreVersion(s.id, 1, approver, { canApprove: true });
    const after = await db.solution.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.content).toBe("Line one\nLine two");
    const v3 = (await versions()).find((v) => v.version === 3);
    expect(v3?.note).toBe("Restored from version 1");

    // A direct edit by an approver withdraws a waiting revision.
    await updateSolution(s.id, { title: s.title, content: "Proposed", isPublic: true }, author);
    await updateSolution(s.id, { title: s.title, content: "Published directly", isPublic: true }, approver, { canApprove: true });
    expect((await versions()).filter((v) => v.status === "PENDING")).toHaveLength(0);
    expect((await versions()).some((v) => v.status === "WITHDRAWN" && v.content === "Proposed")).toBe(true);
  });

  it("counts one vote per person", async () => {
    const s = await createSolution({ title: "INTKB Rate me", content: "Content" }, author);
    await rateSolution(s.id, voterId, true);
    await rateSolution(s.id, voterId, false);
    const row = await db.solution.findUniqueOrThrow({ where: { id: s.id } });
    expect([row.helpfulCount, row.unhelpfulCount]).toEqual([0, 1]);
  });
});
