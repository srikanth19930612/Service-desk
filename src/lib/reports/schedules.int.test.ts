import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createSchedule, runDueSchedules, ScheduleError } from "./schedules";

const MARK = "@rs.int.test";
let reportId: string;
let techId: string;
let allId: string;
let requesterId: string;

async function cleanup() {
  const reports = await db.report.findMany({ where: { name: { startsWith: "INTRS " } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityType: "Report", entityId: { in: reports.map((r) => r.id) } } });
  await db.report.deleteMany({ where: { id: { in: reports.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { subject: { startsWith: "INTRS " } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: "INTRS " } } });
  await db.role.deleteMany({ where: { name: { startsWith: "INTRS " } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  // A role that sees only its group's requests, and one that sees everything.
  const groupRole = await db.role.create({
    data: { name: "INTRS group", permissions: { create: [{ module: "requests", action: "view", scope: "GROUP" }, { module: "reports", action: "view", scope: "ALL" }] } },
  });
  const allRole = await db.role.create({
    data: { name: "INTRS all", permissions: { create: [{ module: "requests", action: "view", scope: "ALL" }, { module: "reports", action: "view", scope: "ALL" }] } },
  });
  const mk = (n: string, roleId: string | null, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") =>
    db.user.create({ data: { email: `${n}${MARK}`, name: `RS ${n}`, userType, ...(roleId ? { roles: { create: { roleId } } } : {}) } });
  const tech = await mk("tech", groupRole.id);
  const all = await mk("all", allRole.id);
  const req = await mk("req", null, "REQUESTER");
  techId = tech.id;
  allId = all.id;
  requesterId = req.id;
  const gA = await db.technicianGroup.create({ data: { name: "INTRS Alpha", members: { create: { userId: tech.id } } } });
  const gB = await db.technicianGroup.create({ data: { name: "INTRS Beta" } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  for (const [subject, groupId] of [
    ["INTRS one", gA.id],
    ["INTRS two", gB.id],
  ] as const) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({ data: { number: Number(nextval), subject, requesterId: req.id, groupId, statusId: open.id } });
  }
  reportId = (
    await db.report.create({
      data: {
        name: "INTRS By group",
        ownerId: all.id,
        config: { dataset: "requests", type: "summary", groupBy: "group", measure: "count", interval: "month", columns: [], filters: { group: [gA.id, gB.id] }, period: "all" },
      },
    })
  ).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("scheduled reports", () => {
  it("refuses recipients who cannot see the data", async () => {
    await expect(createSchedule(reportId, { frequency: "DAILY", day: 1, hour: 8, timeZone: "UTC" }, [techId, requesterId], allId)).rejects.toBeInstanceOf(ScheduleError);
  });

  it("emails each recipient their own view, once per run", async () => {
    const s = await createSchedule(reportId, { frequency: "DAILY", day: 1, hour: 8, timeZone: "UTC" }, [techId, allId], allId);
    const later = new Date(s.nextRunAt.getTime() + 60_000);
    const [a, b] = await Promise.all([runDueSchedules(later), runDueSchedules(later)]);
    expect(a.emails + b.emails).toBe(2);
    const mails = await db.emailMessage.findMany({ where: { entityType: "Report", entityId: reportId } });
    const forTech = mails.find((m) => m.toAddresses.includes(`tech${MARK}`))!;
    const forAll = mails.find((m) => m.toAddresses.includes(`all${MARK}`))!;
    expect(forTech.textBody).toContain("INTRS Alpha");
    expect(forTech.textBody).not.toContain("INTRS Beta");
    expect(forAll.textBody).toContain("INTRS Beta");
    expect(forAll.htmlBody).toContain(`/reports/${reportId}`);
    const after = await db.reportSchedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.nextRunAt.getTime()).toBeGreaterThan(later.getTime());
    // Nothing is due any more.
    expect((await runDueSchedules(later)).emails).toBe(0);
  });
});
