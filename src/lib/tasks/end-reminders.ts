// "Notify before scheduled end" (the reference's Notify Before Schedule End template): tells a
// task's owner a set time before the task is due to end, as ./reminders does for the start.
// Each task is reminded once per scheduled end; moving the end re-arms the reminder. Project
// tasks end on their due date.
import { db } from "@/lib/db";
import { LIVE_TASK } from "@/lib/projects/trash";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { formatDateTimeFor } from "@/lib/time";

type Due = {
  title: string;
  end: Date;
  minutes: number;
  owner: { name: string; email: string; isActive: boolean; dateTimeFormat: string | null } | null;
  parent: string;
  url: string;
  entity: { entityType: string; entityId: string };
  mark: () => Promise<unknown>;
};

const OPEN = { notIn: ["COMPLETED", "CANCELED"] as ("COMPLETED" | "CANCELED")[] };
const ownerSel = { select: { name: true, email: true, isActive: true, dateTimeFormat: true } };
const unsent = (end: Date | null, sentFor: Date | null): end is Date => Boolean(end) && sentFor?.getTime() !== end!.getTime();

async function dueTasks(now: Date): Promise<Due[]> {
  // The longest choice is a week; ends more than an hour past are left alone.
  const window = { gte: new Date(now.getTime() - 60 * 60_000), lte: new Date(now.getTime() + 7 * 24 * 60 * 60_000) };
  const base = { notifyBeforeEndMinutes: { not: null }, status: OPEN, ownerId: { not: null } };
  const [requestTasks, workTasks, activities, projectTasks] = await Promise.all([
    db.requestTask.findMany({ where: { ...base, scheduledEnd: window }, include: { owner: ownerSel, request: { select: { number: true } } } }),
    db.workTask.findMany({ where: { ...base, scheduledEnd: window }, include: { owner: ownerSel, problem: { select: { number: true } }, change: { select: { number: true } }, release: { select: { number: true } } } }),
    db.activity.findMany({ where: { ...base, scheduledEnd: window }, include: { owner: ownerSel } }),
    db.projectTask.findMany({ where: { ...base, ...LIVE_TASK, dueDate: window }, include: { owner: ownerSel, project: { select: { title: true } } } }),
  ]);
  const out: Due[] = [];
  for (const t of requestTasks) {
    if (!unsent(t.scheduledEnd, t.endRemindedFor)) continue;
    const end = t.scheduledEnd;
    out.push({
      title: t.title, end, minutes: t.notifyBeforeEndMinutes!, owner: t.owner,
      parent: `request #${t.request.number}`,
      url: `${appUrl()}/tasks/request/${t.id}`,
      entity: { entityType: "Request", entityId: t.requestId },
      mark: () => db.requestTask.update({ where: { id: t.id }, data: { endRemindedFor: end } }),
    });
  }
  for (const t of workTasks) {
    if (!unsent(t.scheduledEnd, t.endRemindedFor)) continue;
    const end = t.scheduledEnd;
    const [kind, number, entityType, entityId] = t.problem
      ? ["problem", t.problem.number, "Problem", t.problemId!]
      : t.change
        ? ["change", t.change.number, "Change", t.changeId!]
        : ["release", t.release!.number, "Release", t.releaseId!];
    out.push({
      title: t.title, end, minutes: t.notifyBeforeEndMinutes!, owner: t.owner,
      parent: `${kind} ${number}`,
      url: `${appUrl()}/tasks/work/${t.id}`,
      entity: { entityType: entityType as string, entityId: entityId as string },
      mark: () => db.workTask.update({ where: { id: t.id }, data: { endRemindedFor: end } }),
    });
  }
  for (const t of activities) {
    if (!unsent(t.scheduledEnd, t.endRemindedFor)) continue;
    const end = t.scheduledEnd;
    out.push({
      title: t.title, end, minutes: t.notifyBeforeEndMinutes!, owner: t.owner,
      parent: "an activity",
      url: `${appUrl()}/activities/${t.id}`,
      entity: { entityType: "Activity", entityId: t.id },
      mark: () => db.activity.update({ where: { id: t.id }, data: { endRemindedFor: end } }),
    });
  }
  for (const t of projectTasks) {
    if (!unsent(t.dueDate, t.endRemindedFor)) continue;
    const end = t.dueDate;
    out.push({
      title: t.title, end, minutes: t.notifyBeforeEndMinutes!, owner: t.owner,
      parent: `project ${t.project.title}`,
      url: `${appUrl()}/tasks/project/${t.id}`,
      entity: { entityType: "Project", entityId: t.projectId },
      mark: () => db.projectTask.update({ where: { id: t.id }, data: { endRemindedFor: end } }),
    });
  }
  return out.filter((t) => t.end.getTime() - t.minutes * 60_000 <= now.getTime());
}

/** Sends the end reminders that are due; returns how many tasks were reminded. */
export async function sendTaskEndReminders(now = new Date()) {
  let sent = 0;
  for (const t of await dueTasks(now)) {
    if (t.owner?.isActive) {
      await notifyEvent(
        db,
        "task.end.owner",
        { "task.title": t.title, "task.parent": t.parent, "task.end": formatDateTimeFor(t.owner, t.end), "user.name": t.owner.name, "task.dueBy": "", "actor.name": "" },
        [t.owner.email],
        { ...t.entity, link: { label: "Open the task", url: t.url } },
      );
      sent++;
    }
    // Marked even when nobody could be told, so the task is not looked at again for this end.
    await t.mark();
  }
  return sent;
}
