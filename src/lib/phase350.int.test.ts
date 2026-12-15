// Phase 350: "Stage sign-off needed". When a change or release enters a stage that needs a sign-off (created,
// moved on, sent back), the people whose role may give it get a mail with the Sign off button, unless
// another mail of the same move already gave them one (the status mail, a role mail). Never the person
// who moved it; nothing while the template is switched off.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { advanceStage, approveChangeStage, createChange, sendBack, type ChangeActor } from "@/lib/changes/service";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { advanceRelease, approveReleaseStage, createRelease, sendBackRelease, updateRelease } from "@/lib/releases/service";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { recordFocusUrl } from "@/lib/requests/approval-links";

const MARK = "@p350.int.test";
const P = "INTP350 ";
type Name = "mover" | "approver" | "manager" | "owner" | "implementer" | "signer" | "holder";
const u = {} as Record<Name, { id: string; name: string; email: string; type: "user" }>;
const KIND: Record<Name, "TECHNICIAN" | "REQUESTER"> = { mover: "TECHNICIAN", approver: "TECHNICIAN", manager: "TECHNICIAN", owner: "TECHNICIAN", implementer: "TECHNICIAN", signer: "TECHNICIAN", holder: "REQUESTER" };
let normal = "";
let standard = "";
let sponsorId = "";
let plannerId = "";

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((x) => x.id);
  const records = [...(await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } })), ...(await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } }))].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: records } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: records } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.change.deleteMany({ where: { id: { in: records } } });
  await db.release.deleteMany({ where: { id: { in: records } } });
  await db.stageRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of Object.keys(KIND) as Name[]) {
    const x = await db.user.create({ data: { email: `${n}${MARK}`, name: `P350 ${n}`, userType: KIND[n] } });
    u[n] = { id: x.id, name: x.name, email: x.email, type: "user" };
  }
  normal = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } })).id;
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const stamp = Date.now().toString(36);
  // Release roles: one played by anyone that signs off Submission, one (technicians) that signs off Planning.
  sponsorId = (await db.stageRole.create({ data: { module: "RELEASE", key: `role_p350s_${stamp}`, name: `${P}Sponsor`, playedBy: "ALL_USERS", sortOrder: 9000, permissions: { submission: { view: true, approve: true } } } })).id;
  plannerId = (await db.stageRole.create({ data: { module: "RELEASE", key: `role_p350p_${stamp}`, name: `${P}Plan approver`, sortOrder: 9001, permissions: { planning: { view: true, approve: true } } } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const mails = (recordId: string, to: string) => db.emailMessage.findMany({ where: { entityId: recordId, toAddresses: { has: to } }, orderBy: { sendAfter: "asc" } });
const NEEDED = /Sign-off needed/;
const needed = async (recordId: string, n: Name) => (await mails(recordId, u[n].email)).filter((m) => NEEDED.test(m.subject));
const as = (n: Name): ChangeActor => u[n];

/** Switches one event's template off for the length of `run`. */
async function withTemplateOff(event: string, run: () => Promise<void>) {
  const before = await db.notificationTemplate.findUnique({ where: { event } });
  await db.notificationTemplate.upsert({ where: { event }, update: { enabled: false }, create: { event, enabled: false, subject: `${P}off`, body: "off" } });
  try {
    await run();
  } finally {
    if (before) await db.notificationTemplate.update({ where: { event }, data: { enabled: before.enabled } });
    else await db.notificationTemplate.delete({ where: { event } });
  }
}

describe("a change entering a stage that needs a sign-off", () => {
  it("asks its approver, whom no other mail reached, with the change's link and Sign off", async () => {
    // Submission's status mails only the manager; the change approver signs it off.
    const { change: c } = await createChange({ title: `${P}DNS failover`, workflowId: normal, approverId: u.approver.id, managerId: u.manager.id }, as("mover"), { canChooseWorkflow: true });
    const [mail, ...more] = await needed(c.id, "approver");
    expect(more).toEqual([]);
    expect(mail.subject).toContain(`Sign-off needed: ${CHANGE_STAGE_LABEL.submission} stage of ${P}DNS failover`);
    expect(mail.textBody).toContain(`is now in its ${CHANGE_STAGE_LABEL.submission} stage, which waits for your sign-off`);
    expect(mail.textBody).toContain(`${appUrl()}/changes/${c.number}\n\nSign off: ${recordFocusUrl("change", c.number)}`);
    expect(mail.htmlBody).toContain(">Sign off</a>");
    expect(mail.htmlBody).not.toContain(">Reject</a>");
    // The bell opens the change, as the mail's link does.
    expect((await db.notification.findFirstOrThrow({ where: { userId: u.approver.id, entityId: c.id }, orderBy: { createdAt: "desc" } })).link).toBe(`/changes/${c.number}`);
    // The manager reads the status mail, without a button and without this one; the mover hears nothing.
    const manager = await mails(c.id, u.manager.email);
    expect(manager.map((m) => m.subject).filter((s) => NEEDED.test(s))).toEqual([]);
    expect(manager.some((m) => /Change status:/.test(m.subject) && !m.textBody?.includes("Sign off:"))).toBe(true);
    expect(await mails(c.id, u.mover.email)).toEqual([]);
    // Asking signed nothing off.
    expect(await db.stageApproval.count({ where: { changeId: c.id } })).toBe(0);
  });

  it("is not sent to the person who moved it, nor where nobody holds an approving role", async () => {
    const { change: own } = await createChange({ title: `${P}Own approval`, workflowId: normal, approverId: u.mover.id }, as("mover"), { canChooseWorkflow: true });
    expect(await db.emailMessage.count({ where: { entityId: own.id, subject: { contains: "Sign-off needed" } } })).toBe(0);
    const { change: none } = await createChange({ title: `${P}No approver`, workflowId: normal, managerId: u.manager.id }, as("mover"), { canChooseWorkflow: true });
    expect(await db.emailMessage.count({ where: { entityId: none.id, subject: { contains: "Sign-off needed" } } })).toBe(0);
  });

  it("is left out for whoever the status mail already gave Sign off, unless that mail is switched off", async () => {
    // Implementation's status mails the implementer; the owner signs Implementation off.
    const both = await createChange({ title: `${P}Patch window`, workflowId: standard, ownerId: u.owner.id, implementerId: u.owner.id }, as("mover"), { canChooseWorkflow: true });
    await advanceStage(both.change.id, null, as("mover"));
    const owned = await mails(both.change.id, u.owner.email);
    expect(owned.filter((m) => NEEDED.test(m.subject))).toEqual([]);
    expect(owned.filter((m) => /Change status: Implementing/.test(m.subject)).map((m) => m.textBody?.includes(`Sign off: ${recordFocusUrl("change", both.change.number)}`))).toEqual([true]);

    // Someone else implements: the owner gets the sign-off mail, the implementer the status mail alone.
    const apart = await createChange({ title: `${P}Router swap`, workflowId: standard, ownerId: u.owner.id, implementerId: u.implementer.id }, as("mover"), { canChooseWorkflow: true });
    await advanceStage(apart.change.id, null, as("mover"));
    expect((await needed(apart.change.id, "owner")).map((m) => m.subject)).toEqual([expect.stringContaining(`${CHANGE_STAGE_LABEL.implementation} stage`)]);
    expect(await needed(apart.change.id, "implementer")).toEqual([]);

    // The status mail switched off asks nobody, so the owner who implements is asked by this one.
    await withTemplateOff("change.status.roles", async () => {
      const quiet = await createChange({ title: `${P}Quiet status`, workflowId: standard, ownerId: u.owner.id, implementerId: u.owner.id }, as("mover"), { canChooseWorkflow: true });
      await advanceStage(quiet.change.id, null, as("mover"));
      expect(await needed(quiet.change.id, "owner")).toHaveLength(1);
    });
  });

  it("comes back when the change is sent back to the stage, with the comment", async () => {
    const { change: c } = await createChange({ title: `${P}Load balancer`, workflowId: normal, approverId: u.approver.id }, as("mover"), { canChooseWorkflow: true });
    await approveChangeStage(c.id, null, as("approver"));
    await advanceStage(c.id, null, as("mover")); // planning: nobody approves it
    expect(await needed(c.id, "approver")).toHaveLength(1);
    await sendBack(c.id, "submission", "Name the rollback owner.", as("mover"));
    const again = await needed(c.id, "approver");
    expect(again).toHaveLength(2);
    expect(again[1].textBody).toContain("Comment: Name the rollback owner.");
    expect(again[1].textBody).toContain(`Sign off: ${recordFocusUrl("change", c.number)}`);
  });

  it("is not sent while its own template is switched off", async () => {
    await withTemplateOff("change.signoff.needed", async () => {
      const { change: c } = await createChange({ title: `${P}Silent sign-off`, workflowId: normal, approverId: u.approver.id }, as("mover"), { canChooseWorkflow: true });
      expect(await db.emailMessage.count({ where: { entityId: c.id, OR: [{ subject: { contains: "Sign-off needed" } }, { subject: { startsWith: P } }] } })).toBe(0);
    });
  });
});

describe("a release entering a stage that needs a sign-off", () => {
  it("asks a technician given the role earlier, when the release moves on to it", async () => {
    const r = await createRelease({ title: `${P}Billing rollout`, managerId: u.manager.id }, as("mover"));
    // Given Planning's role while the release is in Submission: nothing waits on them yet.
    await updateRelease(r.id, {}, as("mover"), { roles: { [plannerId]: u.signer.id } });
    expect(await needed(r.id, "signer")).toEqual([]);
    await advanceRelease(r.id, "Scope agreed.", as("mover"));
    const [mail, ...more] = await needed(r.id, "signer");
    expect(more).toEqual([]);
    expect(mail.subject).toContain(`Sign-off needed: ${RELEASE_STAGE_LABEL.planning} stage of ${P}Billing rollout`);
    expect(mail.textBody).toContain(`${appUrl()}/releases/${r.number}\n\nSign off: ${recordFocusUrl("release", r.number)}`);
    expect(mail.textBody).toContain("Comment: Scope agreed.");
    expect(await needed(r.id, "manager")).toEqual([]);
  });

  it("asks a requester holding the role once: the role mail on creation, this one when sent back", async () => {
    const r = await createRelease({ title: `${P}Expense portal`, managerId: u.manager.id }, as("mover"), { roles: { [sponsorId]: u.holder.id } });
    // The role mail already gave them Sign off on creation, so this one is left out.
    const told = await mails(r.id, u.holder.email);
    expect(told.map((m) => NEEDED.test(m.subject))).toEqual([false]);
    expect(told[0].textBody).toContain(`Sign off: ${recordFocusUrl("release", r.number)}`);
    await approveReleaseStage(r.id, null, as("holder"));
    await advanceRelease(r.id, null, as("mover"));
    await sendBackRelease(r.id, "submission", "Budget changed.", as("mover"));
    const [mail, ...more] = await needed(r.id, "holder");
    expect(more).toEqual([]);
    // No release page for a requester: My approvals on that release is the link, and the bell's.
    const focus = recordFocusUrl("release", r.number);
    expect(mail.textBody).toContain(`${focus}\n\nSign off: ${focus}`);
    expect(mail.textBody).not.toContain(`/releases/${r.number}`);
    expect((await db.notification.findFirstOrThrow({ where: { userId: u.holder.id, entityId: r.id }, orderBy: { createdAt: "desc" } })).link).toBe(`/approvals?release=${r.number}`);
  });

  it("asks on creation when the role mail did not (switched off)", async () => {
    await withTemplateOff("release.role.assigned", async () => {
      const r = await createRelease({ title: `${P}Travel desk`, managerId: u.manager.id }, as("mover"), { roles: { [sponsorId]: u.holder.id } });
      const told = await mails(r.id, u.holder.email);
      expect(told.map((m) => m.subject)).toEqual([expect.stringContaining(`Sign-off needed: ${RELEASE_STAGE_LABEL.submission} stage`)]);
      expect(told[0].textBody).toContain(`Sign off: ${recordFocusUrl("release", r.number)}`);
    });
  });
});
