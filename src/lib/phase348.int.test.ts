// Phase 348: Phase 343's Approve and Reject buttons in the emails that ask for a problem, change or
// release approval (the level sent, a delegated approval, one taken back by the manager). A button
// opens My approvals with that record's approval first and the decision chosen; each record kind
// has its own address parameter, so a request and a problem of the same number are never mixed up.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { delegateLevelApproval, takeBackLevelApproval, type LevelKind } from "@/lib/approval-level-delegation";
import { levelApprovalMail } from "@/lib/approval-mail";
import { addChangeApprovalLevel } from "@/lib/changes/approvals";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { addApprovalLevel } from "@/lib/problems/approvals";
import { createProblem } from "@/lib/problems/service";
import { addReleaseApprovalLevel } from "@/lib/releases/approvals";
import { createRelease } from "@/lib/releases/service";
import { focusApprovals, focusOn, parseEmailFocus, parseRecordFocus, recordDecisionUrl } from "@/lib/requests/approval-links";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p348.int.test";
const P = "INTP348 ";
type Person = { id: string; name: string; email: string; type: "user" };
const people: Record<"approver" | "delegate" | "owner", Person> = {
  approver: { id: "", name: "P348 approver", email: `approver${MARK}`, type: "user" },
  delegate: { id: "", name: "P348 delegate", email: `delegate${MARK}`, type: "user" },
  owner: { id: "", name: "P348 owner", email: `owner${MARK}`, type: "user" },
};
const KINDS: LevelKind[] = ["problem", "change", "release"];
let delegation: Awaited<ReturnType<typeof getSetting<"delegation">>>;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const records = [
    ...(await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } })),
    ...(await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } })),
    ...(await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } })),
  ].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: records } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: records } } });
  await db.problem.deleteMany({ where: { title: { startsWith: P } } });
  await db.change.deleteMany({ where: { title: { startsWith: P } } });
  await db.release.deleteMany({ where: { title: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  delegation = await getSetting("delegation");
  for (const p of Object.values(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await saveSetting("delegation", delegation);
  await cleanup();
  await db.$disconnect();
});

/** A record of this kind with one approval level sent to the approver. */
async function waiting(kind: LevelKind, title: string) {
  const owner = people.owner;
  if (kind === "problem") {
    const p = await createProblem({ title: `${P}${title}`, technicianId: owner.id }, owner);
    await addApprovalLevel(p.id, { name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, owner);
    return { recordId: p.id, number: p.number, approvalId: (await db.problemApproval.findFirstOrThrow({ where: { level: { problemId: p.id } } })).id, path: `/problems/${p.number}?tab=approvals` };
  }
  if (kind === "change") {
    const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}${title}`, workflowId, ownerId: owner.id }, owner, { canChooseWorkflow: true });
    await addChangeApprovalLevel(change.id, { stage: change.stage, name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, owner);
    return { recordId: change.id, number: change.number, approvalId: (await db.changeApproval.findFirstOrThrow({ where: { level: { changeId: change.id } } })).id, path: `/changes/${change.number}?tab=stages` };
  }
  const r = await createRelease({ title: `${P}${title}`, managerId: owner.id }, owner);
  await addReleaseApprovalLevel(r.id, { stage: "submission", name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, owner);
  return { recordId: r.id, number: r.number, approvalId: (await db.releaseApproval.findFirstOrThrow({ where: { level: { releaseId: r.id } } })).id, path: `/releases/${r.number}?tab=stages` };
}

const statusOf = async (kind: LevelKind, id: string) =>
  (kind === "problem" ? await db.problemApproval.findUniqueOrThrow({ where: { id } }) : kind === "change" ? await db.changeApproval.findUniqueOrThrow({ where: { id } }) : await db.releaseApproval.findUniqueOrThrow({ where: { id } })).status;

const mailTo = (recordId: string, to: string, subject: string) => db.emailMessage.findFirstOrThrow({ where: { entityId: recordId, toAddresses: { has: to }, subject: { startsWith: subject } }, orderBy: { sendAfter: "desc" } });

describe.each(KINDS)("the %s approval email", (kind) => {
  it("carries Approve and Reject buttons for that record, keeps its links, and decides nothing", async () => {
    const w = await waiting(kind, `${kind} mail`);
    const mail = await mailTo(w.recordId, people.approver.email, "Approval needed:");
    const approve = `${appUrl()}/approvals?${kind}=${w.number}&decision=approve`;
    const reject = `${appUrl()}/approvals?${kind}=${w.number}&decision=reject`;
    expect(mail.textBody).toContain(`Approve: ${approve}`);
    expect(mail.textBody).toContain(`Reject: ${reject}`);
    expect(mail.textBody).toContain(`${appUrl()}${w.path}`);
    expect(mail.textBody).toContain(`All your approvals:\n${appUrl()}/approvals`);
    expect(mail.htmlBody).toContain(`href="${approve.replace("&", "&amp;")}"`);
    expect(mail.htmlBody).toContain(`href="${reject.replace("&", "&amp;")}"`);
    expect(mail.htmlBody).toMatch(/>Approve<\/a>[\s\S]*>Reject<\/a>/);
    // The bell notice still opens the record, as before the buttons.
    const notice = await db.notification.findFirstOrThrow({ where: { userId: people.approver.id, entityId: w.recordId }, orderBy: { createdAt: "desc" } });
    expect(notice.link).toBe(w.path);
    // Sending it decided nothing.
    expect(await statusOf(kind, w.approvalId)).toBe("PENDING");
  });
});

describe("other mails asking for a decision", () => {
  it("the delegate's mail carries the buttons", async () => {
    await saveSetting("delegation", { ...delegation, enabled: true, adHoc: true, originalApproverActs: true, approvals: "none" });
    const w = await waiting("problem", "delegated");
    await delegateLevelApproval("problem", w.approvalId, people.delegate.id, people.approver);
    const mail = await mailTo(w.recordId, people.delegate.email, "Approval needed:");
    expect(mail.textBody).toContain("delegated their approval");
    expect(mail.textBody).toContain(`Reject: ${recordDecisionUrl("problem", w.number, "reject")}`);
    expect(mail.htmlBody).toMatch(/>Approve<\/a>[\s\S]*>Reject<\/a>/);
  });

  it("the approver's mail when the manager takes a delegation back carries them, the 'delegated' notice does not", async () => {
    await saveSetting("delegation", { ...delegation, enabled: true, adHoc: true, originalApproverActs: true, approvals: "none" });
    const w = await waiting("release", "taken back");
    // The release's manager (the owner here) delegates the approver's approval, then takes it back.
    await delegateLevelApproval("release", w.approvalId, people.delegate.id, people.owner);
    const told = await mailTo(w.recordId, people.approver.email, "Approval delegated:");
    expect(told.textBody).not.toContain("decision=");
    await takeBackLevelApproval("release", w.approvalId, people.owner);
    const back = await mailTo(w.recordId, people.approver.email, "Approval back with you:");
    expect(back.textBody).toContain(`Approve: ${recordDecisionUrl("release", w.number, "approve")}`);
    expect(back.htmlBody).toMatch(/>Approve<\/a>[\s\S]*>Reject<\/a>/);
  });

  it("builds the buttons from the kind and number alone; the rest is escaped", () => {
    const m = levelApprovalMail({ kind: "change", number: 9, ref: "CH-9", recordUrl: "https://x.test/changes/9", subject: "S", lead: '<script>alert(1)</script> "x"' });
    expect(m.html).toContain(`href="${recordDecisionUrl("change", 9, "approve").replace("&", "&amp;")}"`);
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
  });
});

describe("opening My approvals from the email", () => {
  it("reads exactly one record kind, its number and a known decision from the address", () => {
    expect(parseRecordFocus({ problem: "12", decision: "reject" })).toEqual({ kind: "problem", number: 12, decision: "REJECTED" });
    expect(parseRecordFocus({ change: "7", decision: "approve" })).toEqual({ kind: "change", number: 7, decision: "APPROVED" });
    expect(parseRecordFocus({ release: "3" })).toEqual({ kind: "release", number: 3, decision: null });
    expect(parseRecordFocus({ request: "42", decision: "approve" })).toEqual({ kind: "request", number: 42, decision: "APPROVED" });
    // None, two kinds at once, or a number that is not one focus nothing.
    expect(parseRecordFocus({ decision: "approve" })).toBeNull();
    expect(parseRecordFocus({ request: "12", problem: "12" })).toBeNull();
    for (const v of ["", "4x", "-1", "12345678901"]) expect(parseRecordFocus({ problem: v })).toBeNull();
    expect(parseRecordFocus({ change: ["7"] })).toBeNull();
    // Phase 343's request-only reading is unchanged.
    expect(parseEmailFocus({ request: "42", decision: "reject" })).toEqual({ number: 42, decision: "REJECTED" });
  });

  it("focuses only the record of the email's kind, even when a request has the same number", () => {
    const requests = [{ id: "r12", stage: { request: { number: 12 } } }, { id: "r5", stage: { request: { number: 5 } } }];
    const problems = [{ id: "p5", n: 5 }, { id: "p12", n: 12 }];
    const focus = parseRecordFocus({ problem: "12", decision: "reject" });
    const p = focusOn(problems, focus, "problem", (a) => a.n);
    expect(p.list.map((a) => a.id)).toEqual(["p12", "p5"]);
    expect([...p.focused].map((a) => a.id)).toEqual(["p12"]);
    expect(focusApprovals(requests, focus).focused.size).toBe(0);
    // And the other way round: a request address never focuses problem 12.
    const back = parseRecordFocus({ request: "12" });
    expect(focusOn(problems, back, "problem", (a) => a.n).focused.size).toBe(0);
    expect([...focusApprovals(requests, back).focused].map((a) => a.id)).toEqual(["r12"]);
  });
});
