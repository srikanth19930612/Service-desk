"use server";

// Phase 437: a task, an activity, a reminder or an announcement for the panel at the side of Home and
// the dashboards: what its own page shows first, with the actions that finish it. Each is read as its
// page reads it, so the panel shows nothing the person could not open.
import Link from "next/link";
import type { ReactNode } from "react";
import { ConfirmButton } from "@/components/action-form";
import { FollowButton } from "@/components/announcement-discussion";
import { ReminderForm } from "@/components/reminders";
import { RichText } from "@/components/rich-text";
import { Badge } from "@/components/ui";
import { activityWhereFor, TASK_STATUS_LABEL } from "@/lib/activities";
import { openAnnouncement } from "@/lib/announcements";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { recordLink } from "@/lib/panel-links";
import { myReminder } from "@/lib/reminders";
import { taskContext, taskUrl, type TaskPageKind } from "@/lib/tasks/context";
import { taskRights } from "@/lib/tasks/operations";
import { formatDateTime } from "@/lib/time";
import { setActivityStatusAction } from "./activities/actions";
import { completeReminderAction } from "./reminders/actions";
import { closeTaskAction, pickUpTaskAction } from "./tasks/actions";

export type RecordPanelContent = { kicker: string; title: string; tools: ReactNode; body: ReactNode };

/** The record at this address, or null when there is none the person may see. */
export async function recordPanelAction(href: string): Promise<RecordPanelContent | null> {
  const user = await requireUser();
  const record = typeof href === "string" ? recordLink(href) : null;
  // The console's records: a requester has the portal.
  if (!record || user.userType !== "TECHNICIAN") return null;
  switch (record.kind) {
    case "task":
      return taskPanel(user, record.task, record.id);
    case "activity":
      return activityPanel(user, record.id);
    case "reminder":
      return reminderPanel(user, record.id);
    case "announcement":
      return announcementPanel(user, record.id);
    default:
      // A request has a panel of its own.
      return null;
  }
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 text-[0.8125rem] sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-[0.75rem] text-sd-muted">{label}</dt>
          <dd className="mt-0.5 break-words text-sd-text">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Described({ rows, text }: { rows: [string, ReactNode][]; text: string | null }) {
  return (
    <div className="space-y-6">
      <Facts rows={rows} />
      <section>
        <h3 className="text-[0.8125rem] font-semibold text-sd-title">Description</h3>
        <p className="mt-1 whitespace-pre-wrap break-words text-[0.875rem] text-sd-text">{text || "No description."}</p>
      </section>
    </div>
  );
}

const DONE = ["COMPLETED", "CANCELED"];

async function taskPanel(user: CurrentUser, kind: TaskPageKind, id: string): Promise<RecordPanelContent | null> {
  const ctx = await taskContext(user, kind, id);
  if (!ctx) return null;
  const t = ctx.row;
  const { canEdit } = await taskRights(user, ctx);
  // A project task is scheduled by the day, and its due date is its scheduled end.
  const due = "dueAt" in t ? (t.dueAt ? formatDateTime(t.dueAt) : null) : t.dueDate ? dayText(t.dueDate) : null;
  const percent = "percentComplete" in t ? t.percentComplete : t.percent;
  const parent = ctx.parent.url.replace(/^https?:\/\/[^/]+/, "");
  return {
    kicker: "Task",
    title: t.title,
    tools: (
      <>
        {canEdit && !DONE.includes(t.status) ? <ConfirmButton action={closeTaskAction.bind(null, kind, id)} label="Close task" variant="primary" confirm="Mark this task completed?" /> : null}
        {canEdit && t.ownerId !== user.id ? <ConfirmButton action={pickUpTaskAction.bind(null, kind, id)} label="Pick up" /> : null}
        {canEdit ? (
          <Link href={`${taskUrl(kind, id)}?edit=1`} className="inline-flex h-8 items-center px-2 text-[0.8125rem] font-medium text-indigo-700 hover:underline">
            Edit
          </Link>
        ) : null}
      </>
    ),
    body: (
      <Described
        text={t.description}
        rows={[
          [
            "Belongs to",
            <Link key="parent" href={parent} className="text-indigo-700 hover:underline">
              {ctx.parent.label}
            </Link>,
          ],
          ["Status", <Badge key="status">{TASK_STATUS_LABEL[t.status]}</Badge>],
          ["Owner", t.owner?.name],
          ["Group", t.group?.name],
          ["Due by", due],
          ["Priority", t.priority?.name],
          ["Task type", t.taskType?.name],
          ["% completed", percent === null || percent === undefined ? null : `${percent}%`],
        ]}
      />
    ),
  };
}

async function activityPanel(user: CurrentUser, id: string): Promise<RecordPanelContent | null> {
  const view = activityWhereFor(user, "view");
  const edit = activityWhereFor(user, "edit");
  const a = view ? await db.activity.findFirst({ where: { AND: [view, { id }] }, include: { owner: { select: { name: true } }, group: { select: { name: true } }, createdBy: { select: { name: true } } } }) : null;
  if (!a) return null;
  const canEdit = edit ? (await db.activity.count({ where: { AND: [edit, { id }] } })) > 0 : false;
  return {
    kicker: "Activity",
    title: a.title,
    tools: canEdit && !DONE.includes(a.status) ? <ConfirmButton action={setActivityStatusAction.bind(null, id, "COMPLETED")} label="Mark complete" variant="primary" /> : null,
    body: (
      <Described
        text={a.description}
        rows={[
          ["Status", <Badge key="status">{TASK_STATUS_LABEL[a.status]}</Badge>],
          ["Due by", a.dueAt ? formatDateTime(a.dueAt) : null],
          ["Owner", a.owner?.name],
          ["Group", a.group?.name],
          ["Created by", a.createdBy?.name],
          ["Created", formatDateTime(a.createdAt)],
        ]}
      />
    ),
  };
}

async function reminderPanel(user: CurrentUser, id: string): Promise<RecordPanelContent | null> {
  const r = await myReminder(user.id, id);
  if (!r) return null;
  return {
    kicker: "Reminder",
    title: r.note,
    tools: r.completedAt ? <Badge>Completed</Badge> : <ConfirmButton action={completeReminderAction.bind(null, id)} label="Mark as completed" variant="primary" />,
    body: (
      <div className="max-w-md">
        <ReminderForm reminder={r} idPrefix="panel-reminder" />
        <p className="mt-3 text-[0.75rem] text-sd-muted">A new date or a new email choice makes it ring again.</p>
      </div>
    ),
  };
}

async function announcementPanel(user: CurrentUser, id: string): Promise<RecordPanelContent | null> {
  const a = await openAnnouncement(id, user, "console");
  if (!a) return null;
  const comments = await db.announcementComment.count({ where: { announcementId: id } });
  return {
    kicker: "Announcement",
    title: a.title,
    tools: <FollowButton id={id} where="console" following={a.following} />,
    body: (
      <div className="space-y-6">
        <Facts
          rows={[
            ["Published", formatDateTime(a.startsAt)],
            ["By", a.createdBy?.name],
            ...(a.type ? ([["Type", a.type.name]] as [string, ReactNode][]) : []),
            ...(a.priority ? ([["Priority", a.priority.name]] as [string, ReactNode][]) : []),
          ]}
        />
        <RichText html={a.bodyHtml} text={a.body} className="text-[0.875rem] text-sd-text" />
        <p className="border-t border-sd-border pt-4 text-[0.8125rem]">
          <Link href={`/announcements/${id}#announcement-comments`} className="font-medium text-indigo-700 hover:underline">
            {comments ? `Read ${comments} comment${comments === 1 ? "" : "s"} and reply` : "Write a comment"}
          </Link>
        </p>
      </div>
    ),
  };
}
