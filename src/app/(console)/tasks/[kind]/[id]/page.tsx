// A task's own page, as in the reference: Details, Comments and History. Tasks are still
// edited on the Tasks tab of the record they belong to.
import Link from "next/link";
import { notFound } from "next/navigation";
import { CommentThread } from "@/components/comment-thread";
import { BackButton, MetaField, ModuleIcon, PropertiesPanel, PropRow, RecordScreen } from "@/components/screens";
import { Badge } from "@/components/ui";
import { HistoryTab } from "@/components/work-tabs";
import { requireUser } from "@/lib/auth/session";
import { isTaskPageKind, taskCommentsFor, taskContext, taskUrl } from "@/lib/tasks/context";
import { formatDateTime } from "@/lib/time";
import { addTaskCommentAction, deleteTaskCommentAction, editTaskCommentAction } from "../../actions";

const TABS = [
  ["details", "Details"],
  ["comments", "Comments"],
  ["history", "History"],
] as const;
const HISTORY = {
  "task.created": "Task added",
  "task.updated": "Updated",
  "task.status": "Status changed",
  "task.closed": "Closed",
  "task.comment_added": "Comment added",
  "task.comment_replied": "Reply added",
  "task.comment_edited": "Comment edited",
  "task.comment_deleted": "Comment deleted",
};
const STATUS = { OPEN: "Open", IN_PROGRESS: "In progress", ON_HOLD: "On hold", COMPLETED: "Completed", CANCELED: "Canceled" } as const;
const MODULE = { request: "request", problem: "problem", change: "change", release: "release", project: "project" } as const;
const when = (d: Date | null | undefined) => (d ? formatDateTime(d) : null);

export default async function TaskPage({ params, searchParams }: PageProps<"/tasks/[kind]/[id]">) {
  const user = await requireUser();
  const { kind, id } = await params;
  const tab = String((await searchParams).tab ?? "details");
  if (!isTaskPageKind(kind)) notFound();
  const ctx = await taskContext(user, kind, id);
  if (!ctx) notFound();
  const t = ctx.row;
  const base = taskUrl(kind, id);
  const start = "scheduledStart" in t ? t.scheduledStart : t.startDate;
  const end = "scheduledEnd" in t ? t.scheduledEnd : null;
  const due = "dueAt" in t ? t.dueAt : t.dueDate;
  const percent = "percentComplete" in t ? t.percentComplete : t.percent;
  const details: [string, string | null][] = [
    ["Owner", t.owner?.name ?? null],
    ["Group", t.group?.name ?? null],
    ["Priority", t.priority?.name ?? null],
    ["Scheduled start", when(start)],
    ["Scheduled end", when(end)],
    ["Due", when(due)],
    ["Actual start", when(t.actualStart)],
    ["Actual end", when(t.actualEnd)],
    ["% completed", percent !== null && percent !== undefined ? `${percent}%` : null],
  ];

  return (
    <RecordScreen
      actions={<BackButton href={ctx.parent.url.replace(/^https?:\/\/[^/]+/, "")} label={`the ${MODULE[ctx.parentKind]}`} />}
      icon={<ModuleIcon module="task" size="lg" />}
      reference={`${ctx.parent.label.replace(/^\w/, (c) => c.toUpperCase())} » Task`}
      title={t.title}
      meta={
        <MetaField label="Belongs to">
          <Link href={ctx.parent.url.replace(/^https?:\/\/[^/]+/, "")} className="text-indigo-700 hover:underline">
            {ctx.parent.label}
          </Link>
        </MetaField>
      }
      tabs={TABS.map(([key, label]) => ({ key, label, href: `${base}?tab=${key}` }))}
      current={tab}
      aside={
        <PropertiesPanel>
          <PropRow label="Status">
            <Badge shape="square">{STATUS[t.status]}</Badge>
          </PropRow>
          <PropRow label="Owner">{t.owner?.name}</PropRow>
          <PropRow label="Group">{t.group?.name}</PropRow>
          <PropRow label="Due">{when(due)}</PropRow>
        </PropertiesPanel>
      }
    >
      {tab === "comments" ? (
        <TaskComments kind={kind} id={id} readerId={user.id} canModerate={ctx.canModerate} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Task", id }} labels={HISTORY} />
      ) : (
        <div className="space-y-4">
          <dl className="grid max-w-3xl gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label} className="flex gap-3">
                <dt className="w-32 shrink-0 text-slate-500">{label}</dt>
                <dd>{value ?? "—"}</dd>
              </div>
            ))}
          </dl>
          <section>
            <h2 className="text-sm font-semibold">Description</h2>
            <p className="mt-1 max-w-3xl text-sm whitespace-pre-wrap text-slate-700">{t.description ?? "No description."}</p>
          </section>
          <p className="text-sm text-slate-600">
            Change the task on the{" "}
            <Link href={ctx.parent.url.replace(/^https?:\/\/[^/]+/, "")} className="text-indigo-700 hover:underline">
              Tasks tab of the {MODULE[ctx.parentKind]}
            </Link>
            .
          </p>
        </div>
      )}
    </RecordScreen>
  );
}

async function TaskComments({ kind, id, readerId, canModerate }: { kind: "request" | "work" | "project"; id: string; readerId: string; canModerate: boolean }) {
  const rows = await taskCommentsFor(kind, id);
  // Task comments are for the desk: nothing is shown to requesters.
  const comments = rows.map((c) => ({ ...c, showToRequester: false, replies: c.replies.map((r) => ({ ...r, showToRequester: false })) }));
  return (
    <CommentThread
      headingId="task-comments"
      comments={comments}
      readerId={readerId}
      tech={false}
      canModerate={canModerate}
      emptyText="No comments yet."
      actions={{
        add: (parentId) => addTaskCommentAction.bind(null, kind, id, parentId),
        edit: (commentId) => editTaskCommentAction.bind(null, commentId),
        remove: (commentId) => deleteTaskCommentAction.bind(null, commentId),
        // Never offered: there is no requester lock on task comments.
        shown: () => async () => ({}),
      }}
    />
  );
}
