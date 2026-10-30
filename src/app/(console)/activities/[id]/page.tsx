import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { Badge, Card, PageHeader } from "@/components/ui";
import { activityWhereFor, TASK_STATUS_LABEL } from "@/lib/activities";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadRequestOptions } from "@/lib/requests/options";
import { formatDateTime } from "@/lib/time";
import { deleteActivityAction, saveActivityAction, setActivityStatusAction } from "../actions";
import { ActivityForm } from "../activity-form";
import { defaultTaskLayout } from "@/lib/tasks/layout-store";

const ACTIONS: Record<string, string> = { "activity.created": "created it", "activity.updated": "updated it" };

export default async function ActivityPage({ params }: PageProps<"/activities/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const view = activityWhereFor(user, "view");
  const a = view
    ? await db.activity.findFirst({
        where: { AND: [view, { id }] },
        include: { owner: { select: { name: true } }, group: { select: { name: true } }, createdBy: { select: { name: true } } },
      })
    : null;
  if (!a) notFound();
  const edit = activityWhereFor(user, "edit");
  const [canEdit, options, history] = await Promise.all([
    edit ? db.activity.count({ where: { AND: [edit, { id }] } }).then(Boolean) : false,
    loadRequestOptions(),
    db.auditLog.findMany({ where: { entityType: "Activity", entityId: id }, orderBy: { createdAt: "desc" }, take: 50, include: { actor: { select: { name: true } } } }),
  ]);
  const open = a.status !== "COMPLETED" && a.status !== "CANCELED";
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/activities", label: "Activities" }}
        title={a.title}
        description={`Created by ${a.createdBy?.name ?? "someone"} on ${formatDateTime(a.createdAt)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {canEdit && open ? <ConfirmButton action={setActivityStatusAction.bind(null, a.id, "COMPLETED")} label="Mark complete" /> : null}
            {canEdit && !open ? <ConfirmButton action={setActivityStatusAction.bind(null, a.id, "OPEN")} label="Reopen" variant="ghost" /> : null}
            {a.createdById === user.id ? <ConfirmButton action={deleteActivityAction.bind(null, a.id)} label="Delete" variant="ghost" confirm="Delete this activity?" /> : null}
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <Badge>{TASK_STATUS_LABEL[a.status]}</Badge>
        <span>Owner: {a.owner?.name ?? "nobody yet"}</span>
        {a.group ? <span>Group: {a.group.name}</span> : null}
        <span>Due: {a.dueAt ? formatDateTime(a.dueAt) : "—"}</span>
      </div>
      {canEdit ? (
        <Card className="p-4">
          <ActivityForm action={saveActivityAction.bind(null, a.id)} values={a} technicians={options.technician} groups={options.group} priorities={options.priority} taskTypes={options.taskType} submitLabel="Save" showStatus layout={await defaultTaskLayout()} />
        </Card>
      ) : (
        <Card className="p-4 text-sm">
          <p className="whitespace-pre-wrap">{a.description || "No description."}</p>
          <p className="mt-3 text-slate-500">Only the owner, the creator and members of its group can change this activity.</p>
        </Card>
      )}
      <Card className="p-4">
        <h2 className="mb-2 font-semibold">History</h2>
        <ul className="space-y-1 text-sm">
          {history.map((h) => (
            <li key={h.id} className="text-slate-600">
              <span className="font-medium text-slate-800">{h.actor?.name ?? "System"}</span> {ACTIONS[h.action] ?? h.action} · {formatDateTime(h.createdAt)}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
