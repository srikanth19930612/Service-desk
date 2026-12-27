// "Notify before scheduled start": tells a task's owner a set time before the task is due to
// start. Runs every few minutes (worker job tasks.start-reminders) over the four task tables.
// Each task is reminded once per scheduled start; moving the start re-arms the reminder.
// Phase 411: a project task starts on a day: from the midnight that begins it in the desk's zone,
// and the mail names the day alone. Its mark keeps the day as stored.
import { db } from "@/lib/db";
import { LIVE_TASK } from "@/lib/projects/trash";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { startOfDay } from "@/lib/tasks/progress";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { appTimeZone, formatDateFor, formatDateTimeFor } from "@/lib/time";

type Due = {
  id: string;
  title: string;
  start: Date;
  /** A project task: the day it starts on, as stored. */
  day?: Date;
  notifyBeforeMinutes: number;
  owner: { name: string; email: string; isActive: boolean; dateTimeFormat: string | null } | null;
  parent: string;
  url: string;
  entity: { entityType: string; entityId: string };
  mark: () => Promise<unknown>;
};

const OPEN = {
  notIn: ["COMPLETED", "CANCELED"] as ("COMPLETED" | "CANCELED")[],
};
const ownerSel = { select: { name: true, email: true, isActive: true, dateTimeFormat: true } };

/** Tasks whose reminder time has come and that were not reminded for this start yet. */
async function dueTasks(now: Date, zone: string): Promise<Due[]> {
  // The longest choice is a week, so nothing starting more than a week ahead can be due.
  const horizon = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
  const recent = new Date(now.getTime() - 60 * 60_000);
  const window = { gte: recent, lte: horizon };
  // A day begins up to 14 hours before or 12 after its UTC midnight: asked for with a day to spare.
  const dayWindow = { gte: new Date(recent.getTime() - 24 * 60 * 60_000), lte: new Date(horizon.getTime() + 24 * 60 * 60_000) };
  const base = {
    notifyBeforeMinutes: { not: null },
    status: OPEN,
    ownerId: { not: null },
  };
  const [requestTasks, workTasks, activities, projectTasks] = await Promise.all(
    [
      db.requestTask.findMany({
        where: { ...base, scheduledStart: window },
        include: { owner: ownerSel, request: { select: { number: true, kind: true } } },
      }),
      db.workTask.findMany({
        where: { ...base, scheduledStart: window },
        include: {
          owner: ownerSel,
          problem: { select: { number: true } },
          change: { select: { number: true } },
          release: { select: { number: true } },
        },
      }),
      db.activity.findMany({
        where: { ...base, scheduledStart: window },
        include: { owner: ownerSel },
      }),
      db.projectTask.findMany({
        where: { ...base, ...LIVE_TASK, startDate: dayWindow },
        include: { owner: ownerSel, project: { select: { title: true } } },
      }),
    ],
  );
  // Phase 509: each by its reference, as its own page has it.
  const [requests, itsm] = await Promise.all([getSetting("requests"), getSetting("itsm")]);
  const out: Due[] = [];
  for (const t of requestTasks) {
    if (
      !t.scheduledStart ||
      t.startRemindedFor?.getTime() === t.scheduledStart.getTime()
    )
      continue;
    const start = t.scheduledStart;
    out.push({
      id: t.id,
      title: t.title,
      start,
      notifyBeforeMinutes: t.notifyBeforeMinutes!,
      owner: t.owner,
      parent: `request ${formatRef(t.request, requests)}`,
      url: `${appUrl()}/requests/${t.request.number}?tab=tasks`,
      entity: { entityType: "Request", entityId: t.requestId },
      mark: () =>
        db.requestTask.update({
          where: { id: t.id },
          data: { startRemindedFor: start },
        }),
    });
  }
  for (const t of workTasks) {
    if (
      !t.scheduledStart ||
      t.startRemindedFor?.getTime() === t.scheduledStart.getTime()
    )
      continue;
    const start = t.scheduledStart;
    const [kind, number, entityType, entityId] = t.problem
      ? ["problem", `${itsm.problemPrefix}${t.problem.number}`, "Problem", t.problemId!]
      : t.change
        ? ["change", `${itsm.changePrefix}${t.change.number}`, "Change", t.changeId!]
        : ["release", `${itsm.releasePrefix}${t.release!.number}`, "Release", t.releaseId!];
    out.push({
      id: t.id,
      title: t.title,
      start,
      notifyBeforeMinutes: t.notifyBeforeMinutes!,
      owner: t.owner,
      parent: `${kind} ${number}`,
      url: `${appUrl()}/${kind}s/${number}?tab=tasks`,
      entity: {
        entityType: entityType as string,
        entityId: entityId as string,
      },
      mark: () =>
        db.workTask.update({
          where: { id: t.id },
          data: { startRemindedFor: start },
        }),
    });
  }
  for (const t of activities) {
    if (
      !t.scheduledStart ||
      t.startRemindedFor?.getTime() === t.scheduledStart.getTime()
    )
      continue;
    const start = t.scheduledStart;
    out.push({
      id: t.id,
      title: t.title,
      start,
      notifyBeforeMinutes: t.notifyBeforeMinutes!,
      owner: t.owner,
      parent: "an activity",
      url: `${appUrl()}/activities/${t.id}`,
      entity: { entityType: "Activity", entityId: t.id },
      mark: () =>
        db.activity.update({
          where: { id: t.id },
          data: { startRemindedFor: start },
        }),
    });
  }
  for (const t of projectTasks) {
    if (!t.startDate || t.startRemindedFor?.getTime() === t.startDate.getTime())
      continue;
    const day = t.startDate;
    const start = startOfDay(day, zone);
    if (start < recent) continue;
    out.push({
      id: t.id,
      title: t.title,
      start,
      day,
      notifyBeforeMinutes: t.notifyBeforeMinutes!,
      owner: t.owner,
      parent: `project ${t.project.title}`,
      url: `${appUrl()}/projects/${t.projectId}?tab=tasks`,
      entity: { entityType: "Project", entityId: t.projectId },
      mark: () =>
        db.projectTask.update({
          where: { id: t.id },
          data: { startRemindedFor: day },
        }),
    });
  }
  return out.filter(
    (t) => t.start.getTime() - t.notifyBeforeMinutes * 60_000 <= now.getTime(),
  );
}

/** Sends the start reminders that are due; returns how many tasks were reminded. */
export async function sendTaskStartReminders(now = new Date(), zone = appTimeZone()) {
  let sent = 0;
  for (const t of await dueTasks(now, zone)) {
    if (t.owner?.isActive) {
      await notifyEvent(
        db,
        "task.start.owner",
        {
          "task.title": t.title,
          "task.parent": t.parent,
          "task.start": t.day ? formatDateFor(t.owner, t.day, "UTC") : formatDateTimeFor(t.owner, t.start),
          "user.name": t.owner.name,
          "task.dueBy": "",
          "actor.name": "",
        },
        [t.owner.email],
        { ...t.entity, link: { label: "Open the task", url: t.url } },
      );
      sent++;
    }
    // Marked even when nobody could be told, so the task is not looked at again for this start.
    await t.mark();
  }
  return sent;
}
