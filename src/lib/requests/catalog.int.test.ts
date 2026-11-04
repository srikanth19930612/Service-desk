import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getSetting, saveSetting, SETTINGS, type SettingValue } from "@/lib/settings";
import { createRequest, updateRequest, type Actor } from "./service";
import { decideApproval } from "./service-extras";
import { findSurvey, scoreAnswers, shouldSendSurvey, surveyEvery } from "./survey";

const MARK = "@catalog.int.test";
let requesterId: string;
let managerId: string;
let templateId: string;
let savedSurvey: SettingValue<"survey">;
const tech: Actor = { id: null, name: "Tech", type: "system" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: "INT catalog template" } });
  await db.user.updateMany({ where: { email: { endsWith: MARK } }, data: { reportingToId: null } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const manager = await db.user.create({ data: { email: `manager${MARK}`, name: "Int Manager" } });
  const requester = await db.user.create({ data: { email: `requester${MARK}`, name: "Int Requester", reportingToId: manager.id } });
  managerId = manager.id;
  requesterId = requester.id;
  const template = await db.requestTemplate.create({
    data: {
      name: "INT catalog template",
      kind: "SERVICE_REQUEST",
      questions: [{ id: "q1", label: "Model", type: "TEXT", required: true }],
      approvalConfig: [{ approvers: [{ type: "manager" }] }],
      taskTemplates: [
        { title: "Prepare", trigger: "create" },
        { title: "Deliver", trigger: "approval" },
      ],
    },
  });
  templateId = template.id;
  savedSurvey = await getSetting("survey");
  await saveSetting("survey", { ...SETTINGS.survey.parse({}), enabled: true, everyNth: 1 });
});

afterAll(async () => {
  // Put back whatever the developer had configured.
  await saveSetting("survey", savedSurvey);
  await cleanup();
  await db.$disconnect();
});

describe("service request from a template", () => {
  it("creates tasks, asks the manager for approval, and adds approval tasks once approved", async () => {
    const r = await createRequest(
      { kind: "SERVICE_REQUEST", templateId, subject: "Laptop please", requesterId },
      { id: requesterId, name: "Int Requester", type: "user" },
      { source: "portal", answers: [{ id: "q1", label: "Model", value: "Developer" }] },
    );

    let tasks = await db.requestTask.findMany({ where: { requestId: r.id } });
    expect(tasks.map((t) => t.title)).toEqual(["Prepare"]);
    const pending = await db.approval.findFirstOrThrow({ where: { stage: { requestId: r.id } } });
    expect(pending.approverId).toBe(managerId);
    const held = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } });
    expect(held.approvalStatus).toBe("PENDING");
    expect(held.answers).toEqual([{ id: "q1", label: "Model", value: "Developer" }]);
    expect(await db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: `manager${MARK}` } } })).toBe(1);

    await decideApproval(pending.id, "APPROVED", "Fine", { id: managerId, name: "Int Manager", type: "user" });
    tasks = await db.requestTask.findMany({ where: { requestId: r.id }, orderBy: { createdAt: "asc" } });
    expect(tasks.map((t) => t.title)).toEqual(["Prepare", "Deliver"]);
    const approved = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(approved.approvalStatus).toBe("APPROVED");
  });

  it("blocks the request for manual approval setup when no approver can be found", async () => {
    const orphan = await db.user.create({ data: { email: `orphan${MARK}`, name: "No Manager" } });
    const r = await createRequest(
      { kind: "SERVICE_REQUEST", templateId, subject: "Who approves me?", requesterId: orphan.id },
      { id: orphan.id, name: "No Manager", type: "user" },
      { source: "portal", answers: [{ id: "q1", label: "Model", value: "Standard" }] },
    );
    const row = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true, approvalStages: true } });
    expect(row.approvalStatus).toBe("PENDING");
    expect(row.approvalStages).toHaveLength(0);
    expect(row.status.systemKey).toBe("on_hold");
    const note = await db.requestComment.findFirstOrThrow({ where: { requestId: r.id, kind: "NOTE" } });
    expect(note.isPublic).toBe(false);
    expect(note.body).toMatch(/no approver could be found/);
    // "On approval" tasks must not exist yet.
    expect((await db.requestTask.findMany({ where: { requestId: r.id } })).map((t) => t.title)).toEqual(["Prepare"]);
  });

  it("emails a survey when the request is closed, and the link works once", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "Survey me", requesterId }, tech);
    const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
    await updateRequest(r.id, { statusId: closed.id, resolution: "Done" }, tech);

    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityId: r.id, subject: { contains: "How did we do" } } });
    const token = mail.textBody!.match(/\/survey\/([A-Za-z0-9_-]+)/)![1];
    const found = await findSurvey(token);
    expect("survey" in found).toBe(true);
    expect("error" in (await findSurvey("not-a-token"))).toBe(true);
  });
});

describe("survey helpers", () => {
  it("sends on every Nth completion", () => {
    expect(shouldSendSurvey(true, 1, 3)).toBe(true);
    expect(shouldSendSurvey(true, 2, 3)).toBe(false);
    expect(shouldSendSurvey(true, 2, 4)).toBe(true);
    // Phase 131: every request ignores N; the counted schedules use it.
    expect(surveyEvery("EVERY", 5)).toBe(1);
    expect(surveyEvery("NTH_ALL", 5)).toBe(5);
    expect(surveyEvery("NTH_REQUESTER", 3)).toBe(3);
    expect(shouldSendSurvey(false, 1, 1)).toBe(false);
  });

  it("scores ratings and yes / no answers", () => {
    expect(
      scoreAnswers([
        { questionId: "a", text: "", type: "RATING", value: "4" },
        { questionId: "b", text: "", type: "YES_NO", value: "yes" },
        { questionId: "c", text: "", type: "TEXT", value: "great" },
      ]),
    ).toBe(4.5);
  });
});
