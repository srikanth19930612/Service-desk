// Phase 349: decision buttons in the change and release mails that already reach the people a CAB vote or
// a stage sign-off waits on: the status mail (a status's "email these roles") and the mail saying they
// were given a role. Approve and Reject for a vote, one Sign off for a sign-off; only the readers with
// that decision waiting get them, and no mail is added. My approvals focuses the vote or sign-off.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { advanceStage, approveChangeStage, castVote, createChange, sendBack, updateChange, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { approveReleaseStage, cancelRelease, createRelease, setReleaseStatus, updateRelease } from "@/lib/releases/service";
import { focusOn, focusSignOffs, parseRecordFocus, recordDecisionUrl, recordFocusUrl, sectionOrder } from "@/lib/requests/approval-links";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p349.int.test";
const P = "INTP349 ";
type Name = "mover" | "owner" | "voter" | "manager" | "away" | "cover" | "signer" | "holder";
const u = {} as Record<Name, { id: string; name: string; email: string; type: "user" }>;
const KIND: Record<Name, "TECHNICIAN" | "REQUESTER"> = { mover: "TECHNICIAN", owner: "TECHNICIAN", voter: "TECHNICIAN", manager: "REQUESTER", away: "TECHNICIAN", cover: "TECHNICIAN", signer: "TECHNICIAN", holder: "REQUESTER" };
let cabId = "";
let normal = "";
let standard = "";
let roleId = "";
let roleKey = "";
let delegation: Awaited<ReturnType<typeof getSetting<"delegation">>>;
let itsm: Awaited<ReturnType<typeof getSetting<"itsm">>>;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((x) => x.id);
  const records = [...(await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } })), ...(await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } }))].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: records } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: records } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.change.deleteMany({ where: { id: { in: records } } });
  await db.release.deleteMany({ where: { id: { in: records } } });
  await db.stageStatus.deleteMany({ where: { name: { startsWith: P } } });
  await db.stageRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.cab.deleteMany({ where: { name: { startsWith: P } } });
  await db.approvalDelegation.deleteMany({ where: { OR: [{ delegatorId: { in: ids } }, { delegateId: { in: ids } }] } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  delegation = await getSetting("delegation");
  itsm = await getSetting("itsm");
  for (const n of Object.keys(KIND) as Name[]) {
    const x = await db.user.create({ data: { email: `${n}${MARK}`, name: `P349 ${n}`, userType: KIND[n] } });
    u[n] = { id: x.id, name: x.name, email: x.email, type: "user" };
  }
  cabId = (await db.cab.create({ data: { name: `${P}Board`, members: { create: [{ userId: u.voter.id }, { userId: u.manager.id }, { userId: u.away.id }] } } })).id;
  normal = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } })).id;
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  // A release role, played by anyone, that signs off Submission.
  roleKey = `role_intp349_${Date.now().toString(36)}`;
  roleId = (await db.stageRole.create({ data: { module: "RELEASE", key: roleKey, name: `${P}Sponsor`, playedBy: "ALL_USERS", sortOrder: 9000, permissions: { submission: { view: true, approve: true } } } })).id;
  // "away" is away: "cover" decides their votes, and they no longer may themselves.
  await saveSetting("delegation", { ...delegation, enabled: true, adHoc: false, originalApproverActs: false, approvals: "none" });
  const day = 86_400_000;
  await db.approvalDelegation.create({ data: { delegatorId: u.away.id, delegateId: u.cover.id, startsAt: new Date(Date.now() - day), endsAt: new Date(Date.now() + day) } });
});

afterAll(async () => {
  await saveSetting("delegation", delegation);
  await saveSetting("itsm", itsm);
  await db.notificationTemplate.deleteMany({ where: { event: "change.status.roles", subject: { startsWith: P } } });
  await cleanup();
  await db.$disconnect();
});

const mails = (recordId: string, to: string) => db.emailMessage.findMany({ where: { entityId: recordId, toAddresses: { has: to } }, orderBy: { sendAfter: "asc" } });
const lastMail = async (recordId: string, to: string, subject: RegExp) => {
  const found = (await mails(recordId, to)).filter((m) => subject.test(m.subject));
  expect(found.length, `a mail matching ${subject} to ${to}`).toBeGreaterThan(0);
  return found[found.length - 1];
};
const amp = (url: string) => url.replace(/&/g, "&amp;");
const as = (n: Name): ChangeActor => u[n];

/** A normal change with the board, moved into CAB evaluation by "mover"; "owner" owns it. */
async function atCab(title: string) {
  const { change } = await createChange({ title: `${P}${title}`, workflowId: normal, ownerId: u.owner.id, cabId }, as("mover"), { canChooseWorkflow: true });
  await advanceStage(change.id, null, as("mover")); // planning
  await advanceStage(change.id, null, as("mover")); // cab
  return change;
}

describe("the mail of a change entering CAB evaluation", () => {
  it("gives its voters Approve and Reject, after the mail's own link, and nobody else", async () => {
    await saveSetting("itsm", { ...itsm, cabRule: "ALL" });
    const c = await atCab("Core switch");
    const approve = recordDecisionUrl("change", c.number, "approve");
    const reject = recordDecisionUrl("change", c.number, "reject");
    const status = /Change status: Waiting for CAB/;

    // A technician voter: the change's link first (the bell opens it), then the two buttons.
    const voter = await lastMail(c.id, u.voter.email, status);
    expect(voter.textBody).toContain(`${appUrl()}/changes/${c.number}\n\nApprove: ${approve}\nReject: ${reject}`);
    expect(voter.htmlBody).toContain(`href="${amp(approve)}"`);
    expect(voter.htmlBody).toMatch(/>Approve<\/a>[\s\S]*>Reject<\/a>/);
    // A voter who is not a technician: My approvals as before, then the buttons.
    const manager = await lastMail(c.id, u.manager.email, status);
    expect(manager.textBody).toContain(`${appUrl()}/approvals\n\nApprove: ${approve}`);
    expect(manager.textBody).not.toContain(`/changes/${c.number}`);
    // The person covering an away voter decides their vote, so gets the buttons; the away voter does not.
    expect((await lastMail(c.id, u.cover.email, status)).textBody).toContain(`Reject: ${reject}`);
    expect((await lastMail(c.id, u.away.email, status)).textBody).not.toContain("decision=");
    // The owner reads the same news without buttons, in a mail of their own.
    const owner = await lastMail(c.id, u.owner.email, status);
    expect(owner.textBody).not.toContain("decision=");
    expect(owner.toAddresses).not.toContain(u.voter.email);

    // The bell notices open what they opened before.
    const bell = async (n: Name) => (await db.notification.findFirstOrThrow({ where: { userId: u[n].id, entityId: c.id }, orderBy: { createdAt: "desc" } })).link;
    expect(await bell("voter")).toBe(`/changes/${c.number}`);
    expect(await bell("manager")).toBe("/approvals");
    // Sending them decided nothing.
    expect((await db.cabVote.findMany({ where: { round: { changeId: c.id } } })).map((v) => v.decision)).toEqual(["PENDING", "PENDING", "PENDING"]);
  });

  it("leaves them out once the vote is cast, and brings them back with a new round", async () => {
    await saveSetting("itsm", { ...itsm, cabRule: "ALL" });
    const c = await atCab("Firewall rules");
    const vote = async (n: "voter" | "manager") => (await db.cabVote.findFirstOrThrow({ where: { approverId: u[n].id, round: { changeId: c.id, isCurrent: true } } })).id;
    await castVote(await vote("voter"), "APPROVED", null, as("voter"));
    // Given a role after voting: the mail has no buttons for them...
    await updateChange(c.id, { implementerId: u.voter.id }, as("mover"));
    expect((await lastMail(c.id, u.voter.email, /You have a role on a change/)).textBody).not.toContain("decision=");
    // ...a rejected round sent back and voted on again does.
    await castVote(await vote("manager"), "REJECTED", "Too risky.", as("manager"));
    await sendBack(c.id, "planning", "Rework the plan.", as("mover"));
    await advanceStage(c.id, null, as("mover"));
    const again = (await mails(c.id, u.voter.email)).filter((m) => /Waiting for CAB/.test(m.subject));
    expect(again).toHaveLength(2);
    expect(again[1].textBody).toContain(`Approve: ${recordDecisionUrl("change", c.number, "approve")}`);
  });

  it("is not sent at all while its template is switched off, buttons or not", async () => {
    const before = await db.notificationTemplate.findUnique({ where: { event: "change.status.roles" } });
    await db.notificationTemplate.upsert({
      where: { event: "change.status.roles" },
      update: { enabled: false },
      create: { event: "change.status.roles", enabled: false, subject: `${P}off`, body: "off" },
    });
    try {
      const c = await atCab("Silent board");
      expect((await mails(c.id, u.voter.email)).filter((m) => /Waiting for CAB|INTP349 off/.test(m.subject))).toEqual([]);
      expect(await db.cabVote.count({ where: { round: { changeId: c.id }, decision: "PENDING" } })).toBe(3);
    } finally {
      if (before) await db.notificationTemplate.update({ where: { event: "change.status.roles" }, data: { enabled: before.enabled } });
      else await db.notificationTemplate.delete({ where: { event: "change.status.roles" } });
    }
  });
});

describe("a stage sign-off", () => {
  it("of a change: the person given the approver role gets one Sign off, and none once it is given", async () => {
    const { change: c } = await createChange({ title: `${P}VPN profile`, workflowId: standard, ownerId: u.owner.id }, as("mover"), { canChooseWorkflow: true });
    await updateChange(c.id, { approverId: u.signer.id }, as("mover"));
    const given = await lastMail(c.id, u.signer.email, /You have a role on a change/);
    expect(given.textBody).toContain(`${appUrl()}/changes/${c.number}\n\nSign off: ${recordFocusUrl("change", c.number)}`);
    expect(given.textBody).not.toContain("decision=");
    expect(given.htmlBody).toContain(">Sign off</a>");
    expect(given.htmlBody).not.toContain(">Reject</a>");
    // Nothing was signed off by sending it.
    expect(await db.stageApproval.count({ where: { changeId: c.id } })).toBe(0);
    await approveChangeStage(c.id, null, as("signer"));
    await updateChange(c.id, { implementerId: u.signer.id }, as("mover"));
    const later = (await mails(c.id, u.signer.email)).filter((m) => /You have a role on a change/.test(m.subject));
    expect(later).toHaveLength(2);
    expect(later[1].textBody).not.toContain("Sign off:");
  });

  it("of a release: a requester holding the role gets Sign off with My approvals as the mail's link, in the role and status mails", async () => {
    const r = await createRelease({ title: `${P}Payroll cutover`, managerId: u.owner.id }, as("mover"));
    const told = await db.stageStatus.create({ data: { module: "RELEASE", stage: "submission", name: `${P}Sponsor asked`, sortOrder: 9998, notifyRoles: [roleKey] } });
    const after = await db.stageStatus.create({ data: { module: "RELEASE", stage: "submission", name: `${P}Sponsor told`, sortOrder: 9999, notifyRoles: [roleKey] } });
    await updateRelease(r.id, {}, as("mover"), { roles: { [roleId]: u.holder.id } });
    const focus = recordFocusUrl("release", r.number);
    const given = await lastMail(r.id, u.holder.email, /You have a role on a release/);
    // No release link for a requester: My approvals on that release is the link (and the bell's).
    expect(given.textBody).toContain(`${focus}\n\nSign off: ${focus}`);
    expect(given.textBody).not.toContain(`/releases/${r.number}`);
    expect((await db.notification.findFirstOrThrow({ where: { userId: u.holder.id, entityId: r.id }, orderBy: { createdAt: "desc" } })).link).toBe(`/approvals?release=${r.number}`);

    await setReleaseStatus(r.id, told.id, null, as("mover"));
    expect((await lastMail(r.id, u.holder.email, /Sponsor asked/)).textBody).toContain(`Sign off: ${focus}`);
    // Signed off: the next status mail has no button.
    await approveReleaseStage(r.id, null, as("holder"));
    await setReleaseStatus(r.id, after.id, null, as("mover"));
    expect((await lastMail(r.id, u.holder.email, /Sponsor told/)).textBody).not.toContain("Sign off:");
  });

  it("waits on nobody once the record is closed: a cancelled release's mail has no button", async () => {
    const r = await createRelease({ title: `${P}Dropped release`, managerId: u.owner.id }, as("mover"));
    // A role signing off Closure, held by the release's manager, who hears of the cancellation.
    const closer = await db.stageRole.create({ data: { module: "RELEASE", key: `${roleKey}_close`, name: `${P}Closer`, sortOrder: 9001, permissions: { closure: { view: true, approve: true } } } });
    await db.releaseRoleHolder.create({ data: { releaseId: r.id, roleId: closer.id, userId: u.owner.id } });
    await cancelRelease(r.id, "No longer needed.", as("mover"));
    expect((await lastMail(r.id, u.owner.email, /Release status: Cancelled/)).textBody).not.toContain("Sign off:");
  });
});

describe("My approvals' focus", () => {
  const signOffs = [
    { module: "RELEASE" as const, number: 12, id: "r12" },
    { module: "CHANGE" as const, number: 7, id: "c7" },
    { module: "CHANGE" as const, number: 12, id: "c12" },
  ];

  it("matches a sign-off by module as well as number", () => {
    const change = focusSignOffs(signOffs, parseRecordFocus({ change: "12" }));
    expect([...change.focused].map((s) => s.id)).toEqual(["c12"]);
    expect(change.list.map((s) => s.id)).toEqual(["c12", "r12", "c7"]);
    expect([...focusSignOffs(signOffs, parseRecordFocus({ release: "12", decision: "reject" })).focused].map((s) => s.id)).toEqual(["r12"]);
    // Problems and requests have no sign-offs.
    expect(focusSignOffs(signOffs, parseRecordFocus({ problem: "12" })).focused.size).toBe(0);
    expect(focusSignOffs(signOffs, null).list).toBe(signOffs);
  });

  it("focuses a change's CAB vote by the change's number", () => {
    const votes = [{ round: { change: { number: 3 } } }, { round: { change: { number: 12 } } }];
    const f = focusOn(votes, parseRecordFocus({ change: "12", decision: "reject" }), "change", (v) => v.round.change.number);
    expect([...f.focused]).toEqual([votes[1]]);
    expect(focusOn(votes, parseRecordFocus({ release: "12" }), "change", (v) => v.round.change.number).focused.size).toBe(0);
  });

  it("puts the sections holding a focused card first, whatever kind the email named", () => {
    const order = ["cab", "signOffs", "change", "release", "problem", "request"] as const;
    // A change's sign-off focused while another change's approval waits: the sign-off comes first.
    expect(sectionOrder(order, new Set(["signOffs"] as const), "change")).toEqual(["signOffs", "cab", "change", "release", "problem", "request"]);
    expect(sectionOrder(order, new Set(["cab", "change"] as const), "change")).toEqual(["cab", "change", "signOffs", "release", "problem", "request"]);
    // Nothing focused: the email's kind first, as before.
    expect(sectionOrder(order, new Set(), "problem")).toEqual(["problem", "cab", "signOffs", "change", "release", "request"]);
    expect(sectionOrder(order, new Set(), null)).toEqual([...order]);
  });
});
