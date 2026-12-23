// Phase 411: a project task due on a day is on time until that day ends for the person looking,
// in My tasks, the Activities queue, the Overdue tasks count of the resources and the scheduler.
// Tasks with a date and time (an activity, a problem's task) keep their moment, midnight UTC too.
import { DateTime } from "luxon";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sortQueue } from "@/lib/activity-queue";
import { loadQueue } from "@/lib/activity-queue-data";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { listTasks } from "@/lib/my-tasks";
import type { Grant } from "@/lib/permissions";
import { createProblem } from "@/lib/problems/service";
import { resourceLoad } from "@/lib/projects/resources";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";
import { saveProject, saveTask } from "@/lib/projects/service";
import { myWeek, teamAvailability } from "@/lib/scheduler";
import { sendTaskEndReminders } from "@/lib/tasks/end-reminders";
import { sendTaskOverdueNotices } from "@/lib/tasks/notices";
import { sendTaskStartReminders } from "@/lib/tasks/reminders";

const MARK = "@p411.int.test";
const P = "INTP411 ";
const INDIA = "Asia/Kolkata";
const NEW_YORK = "America/New_York";
const DUE = new Date("2026-12-23T00:00:00Z");
let actor: { id: string; name: string; type: "user" };
let projectId = "";

/** The technician, reading in `timeZone`; they see only their own work. */
const viewer = (timeZone: string): CurrentUser => {
  const grants: Grant[] = (["projects", "activities", "problems"] as const).map((module) => ({ module, action: "view", scope: "OWN" }));
  return { id: actor.id, email: `lead${MARK}`, name: actor.name, userType: "TECHNICIAN", siteId: null, timeZone, grants, groupIds: [], siteIds: [] };
};

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const projects = (await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  const problems = (await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  const ids = [...projects, ...problems];
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.project.deleteMany({ where: { id: { in: projects } } });
  await db.problem.deleteMany({ where: { id: { in: problems } } });
  await db.activity.deleteMany({ where: { title: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `lead${MARK}`, name: "P411 lead", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
  projectId = (await saveProject(null, { title: `${P}Move` }, actor)).id;
  await saveTask(projectId, null, { title: `${P}Pack`, ownerId: actor.id, startDate: new Date("2026-12-22T00:00:00Z"), dueDate: DUE }, actor);
  // The same instant, but a time someone chose: 5:30 am in India, 7 pm the evening before in New York.
  await db.activity.create({ data: { title: `${P}Call`, ownerId: actor.id, dueAt: DUE, scheduledStart: DUE } });
  const problem = await createProblem({ title: `${P}Outage` }, actor);
  await db.workTask.create({ data: { problemId: problem.id, title: `${P}Read the logs`, ownerId: actor.id, dueAt: DUE } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const range = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 86_400_000) };
const queue = async (zone: string, now: Date) => (await loadQueue(viewer(zone), { view: "mine", showing: "tasks", ...range }, now)).items;

/** Who is late at `now` for someone in `zone`: in My tasks, in the queue and in the resources' count. */
async function late(zone: string, now: string) {
  const at = new Date(now);
  const titles = (rows: { title: string; overdue: boolean }[]) => rows.filter((r) => r.overdue).map((r) => r.title.replace(P, "")).sort();
  const load = await resourceLoad(viewer(zone), { projectId }, at);
  return {
    myTasks: titles((await listTasks(viewer(zone), { who: "mine", open: true }, 200, at)).rows),
    queue: titles(await queue(zone, at)),
    projectTasks: load.find((r) => r.userId === actor.id)!.overdueTasks,
  };
}
const TIMED = ["Call", "Read the logs"];
const onTime = (timed: string[] = TIMED) => ({ myTasks: timed, queue: timed, projectTasks: 0 });
const isLate = { myTasks: ["Call", "Pack", "Read the logs"], queue: ["Call", "Pack", "Read the logs"], projectTasks: 1 };

describe("a project task due on 23 December", () => {
  it("is on time all through that day in India, and late from the next midnight there", async () => {
    // 10:00 on the 23rd: the tasks with a time are late since 5:30.
    expect(await late(INDIA, "2026-12-23T04:30:00Z")).toEqual(onTime());
    expect(await late(INDIA, "2026-12-23T18:29:59Z")).toEqual(onTime());
    expect(await late(INDIA, "2026-12-23T18:30:00Z")).toEqual(isLate);
  });

  it("is on time in New York while it is already late in India", async () => {
    // 8 pm on the 22nd in New York: the day it is due has not begun.
    expect(await late(NEW_YORK, "2026-12-23T01:00:00Z")).toEqual(onTime());
    // 11 pm on the 23rd in New York, 9:30 am on the 24th in India.
    expect(await late(NEW_YORK, "2026-12-24T04:00:00Z")).toEqual(onTime());
    expect(await late(INDIA, "2026-12-24T04:00:00Z")).toEqual(isLate);
    expect(await late(NEW_YORK, "2026-12-24T05:00:00Z")).toEqual(isLate);
  });

  it("carries the day itself, said to be a day; the others carry a moment", async () => {
    const { rows } = await listTasks(viewer(INDIA), { who: "mine", open: true });
    expect(rows.map((r) => [r.title.replace(P, ""), r.dueAt, r.wholeDay])).toEqual(expect.arrayContaining([["Pack", DUE, true], ["Call", DUE, false], ["Read the logs", DUE, false]]));
    const pack = (await queue(INDIA, DUE)).find((i) => i.title === `${P}Pack`)!;
    expect([pack.source, pack.dueAt, pack.scheduledStart, pack.scheduledEnd]).toEqual(["project", DUE, new Date("2026-12-22T00:00:00Z"), DUE]);
  });

  it("comes after what is due earlier that day, and before what is due the day after", async () => {
    const evening = await db.activity.create({ data: { title: `${P}Evening`, ownerId: actor.id, dueAt: new Date("2026-12-23T14:00:00Z") } });
    const next = await db.activity.create({ data: { title: `${P}Next day`, ownerId: actor.id, dueAt: new Date("2026-12-24T06:00:00Z") } });
    try {
      for (const zone of [INDIA, NEW_YORK]) {
        const order = (rows: { title: string }[]) => rows.map((r) => r.title.replace(P, "")).filter((t) => ["Evening", "Pack", "Next day"].includes(t));
        expect(order((await listTasks(viewer(zone), { who: "mine", open: true })).rows), zone).toEqual(["Evening", "Pack", "Next day"]);
        expect(order(sortQueue(await queue(zone, DUE), "due", "asc", zone)), zone).toEqual(["Evening", "Pack", "Next day"]);
      }
    } finally {
      await db.activity.deleteMany({ where: { id: { in: [evening.id, next.id] } } });
    }
  });
});

describe("the scheduler", () => {
  // Sunday 20 December to Saturday the 26th, the days counted in the desk's zone.
  const week = (zone: string) => DateTime.fromISO("2026-12-20", { zone });

  it("puts a project task under its day in My week, without a time", async () => {
    for (const [zone, timed] of [[INDIA, "2026-12-23"], [NEW_YORK, "2026-12-22"]]) {
      const { days } = await myWeek(viewer(zone), week(zone));
      const found = days.flatMap((d) => d.items.map((i) => [d.day.toISODate(), i.title.replace(P, ""), i.wholeDay])).filter(([, title]) => title === "Pack" || title === "Call");
      expect(found, zone).toHaveLength(2);
      expect(found, zone).toEqual(expect.arrayContaining([["2026-12-23", "Pack", true], [timed, "Call", false]]));
    }
  });

  it("keeps a task due on the first day of the week in that week", async () => {
    for (const zone of [INDIA, NEW_YORK]) {
      const titles = async (start: string) => (await myWeek(viewer(zone), DateTime.fromISO(start, { zone }))).days.flatMap((d) => d.items.map((i) => i.title));
      expect(await titles("2026-12-23"), zone).toContain(`${P}Pack`);
      expect(await titles("2026-12-16"), zone).not.toContain(`${P}Pack`);
    }
  });

  it("counts it on its day in the team's week", async () => {
    for (const [zone, expected] of [
      [INDIA, { "2026-12-23": 3 }],
      [NEW_YORK, { "2026-12-22": 2, "2026-12-23": 1 }],
    ] as const) {
      const { rows } = await teamAvailability(viewer(zone), week(zone), { technicianId: actor.id });
      expect(Object.fromEntries(rows[0].days.filter((d) => d.tasks).map((d) => [d.date, d.tasks])), zone).toEqual(expected);
    }
  });
});

// The desk's zone decides (one mail and one mark per task, whoever reads it). The passes look at
// every task, so these run at moments of 2033, where no other test keeps a date, and count the
// mails of this test's records only.
describe("the mails about a project task scheduled from 22 to 23 March 2033", () => {
  const START = new Date("2033-03-22T00:00:00Z");
  const END = new Date("2033-03-23T00:00:00Z");
  // The rules on, with their text as shipped; the desk's own put back afterwards.
  const EVENTS = ["task.start.owner", "task.end.owner", "task.overdue.owner", "task.parent.overdue"];
  let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
  let taskId = "";
  let activityId = "";
  const mails = async () => (await db.emailMessage.findMany({ where: { entityId: { in: [projectId, activityId] } }, orderBy: { createdAt: "asc" }, select: { subject: true, textBody: true } })).map((m) => ({ subject: m.subject.replaceAll(P, ""), text: m.textBody ?? "" }));
  const about = async (what: string) => (await mails()).filter((m) => m.subject.includes("Paint") && m.subject.startsWith(what));

  beforeAll(async () => {
    saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
    await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
    for (const event of EVENTS) {
      const { subject, body } = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
      await db.notificationTemplate.create({ data: { event, enabled: true, subject, body } });
    }
  });

  afterAll(async () => {
    await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
    for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  });

  beforeEach(async () => {
    await db.projectTask.deleteMany({ where: { projectId, title: `${P}Paint` } });
    await db.activity.deleteMany({ where: { title: `${P}Ring` } });
    taskId = (await saveTask(projectId, null, { title: `${P}Paint`, ownerId: actor.id, startDate: START, dueDate: END, notifyBeforeMinutes: 60, notifyBeforeEndMinutes: 60 }, actor)).id;
    // The same instants chosen as times: reminded an hour before, with the time.
    activityId = (await db.activity.create({ data: { title: `${P}Ring`, ownerId: actor.id, scheduledStart: START, scheduledEnd: END, notifyBeforeMinutes: 60, notifyBeforeEndMinutes: 60 } })).id;
    await db.emailMessage.deleteMany({ where: { entityId: { in: [projectId, activityId] } } });
  });

  for (const [zone, starts, ends] of [
    [INDIA, "2033-03-21T18:30:00Z", "2033-03-23T18:30:00Z"],
    // Clocks there are four hours behind UTC by then.
    [NEW_YORK, "2033-03-22T04:00:00Z", "2033-03-24T04:00:00Z"],
  ]) {
    const at = (iso: string, minutes: number) => new Date(new Date(iso).getTime() + minutes * 60_000);

    it(`reminds of the start an hour before that day begins, naming the day (${zone})`, async () => {
      await sendTaskStartReminders(at(starts, -61), zone);
      expect(await about("Starting soon")).toEqual([]);
      await sendTaskStartReminders(at(starts, -59), zone);
      await sendTaskStartReminders(at(starts, -50), zone);
      const sent = await about("Starting soon");
      expect(sent).toHaveLength(1);
      expect(sent[0].text).toContain("22 Mar 2033");
      expect(sent[0].text).not.toMatch(/\d:\d\d/);
      expect((await db.projectTask.findUniqueOrThrow({ where: { id: taskId } })).startRemindedFor).toEqual(START);
    });

    it(`reminds of the end an hour before that day is over, naming the day (${zone})`, async () => {
      await sendTaskEndReminders(at(ends, -61), zone);
      expect(await about("Ending soon")).toEqual([]);
      await sendTaskEndReminders(at(ends, -59), zone);
      await sendTaskEndReminders(at(ends, -50), zone);
      const sent = await about("Ending soon");
      expect(sent).toHaveLength(1);
      expect(sent[0].text).toContain("23 Mar 2033");
      expect(sent[0].text).not.toMatch(/\d:\d\d/);
      expect((await db.projectTask.findUniqueOrThrow({ where: { id: taskId } })).endRemindedFor).toEqual(END);
    });

    it(`leaves a day begun or over for more than an hour alone (${zone})`, async () => {
      await sendTaskStartReminders(at(starts, 61), zone);
      await sendTaskEndReminders(at(ends, 61), zone);
      expect((await mails()).filter((m) => m.subject.includes("Paint"))).toEqual([]);
    });

    it(`says it is overdue once that day is over, and once only (${zone})`, async () => {
      const overdue = async () => (await db.projectTask.findUniqueOrThrow({ where: { id: taskId } })).overdueNotifiedFor;
      await sendTaskOverdueNotices(at(ends, -1), zone);
      expect(await overdue()).toBeNull();
      await sendTaskOverdueNotices(at(ends, 0), zone);
      expect(await overdue()).toEqual(END);
      const sent = (await mails()).filter((m) => m.subject.includes("Paint"));
      expect(sent.length).toBeGreaterThan(0);
      for (const m of sent) expect(m.text).not.toMatch(/\d:\d\d/);
      await sendTaskOverdueNotices(at(ends, 60), zone);
      expect((await mails()).filter((m) => m.subject.includes("Paint"))).toHaveLength(sent.length);
    });
  }

  it("sends nothing again for a day already told, and tells of a new one", async () => {
    await db.projectTask.update({ where: { id: taskId }, data: { startRemindedFor: START, endRemindedFor: END, overdueNotifiedFor: END } });
    await sendTaskStartReminders(new Date("2033-03-21T18:00:00Z"), INDIA);
    await sendTaskEndReminders(new Date("2033-03-23T18:00:00Z"), INDIA);
    await sendTaskOverdueNotices(new Date("2033-03-23T19:00:00Z"), INDIA);
    expect((await mails()).filter((m) => m.subject.includes("Paint"))).toEqual([]);
    await db.projectTask.update({ where: { id: taskId }, data: { dueDate: new Date("2033-03-24T00:00:00Z") } });
    await sendTaskEndReminders(new Date("2033-03-24T18:00:00Z"), INDIA);
    expect(await about("Ending soon")).toHaveLength(1);
  });

  it("keeps an activity's own time", async () => {
    await sendTaskStartReminders(new Date(START.getTime() - 61 * 60_000), INDIA);
    expect((await mails()).filter((m) => m.subject.includes("Ring"))).toEqual([]);
    await sendTaskStartReminders(new Date(START.getTime() - 59 * 60_000), INDIA);
    await sendTaskEndReminders(new Date(END.getTime() - 59 * 60_000), INDIA);
    const sent = (await mails()).filter((m) => m.subject.includes("Ring"));
    expect(sent).toHaveLength(2);
    for (const m of sent) expect(m.text).toMatch(/\d:\d\d/);
  });
});
