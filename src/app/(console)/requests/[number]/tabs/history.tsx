import { db } from "@/lib/db";
import type { FieldChange } from "@/lib/requests/history";
import { formatDateTime } from "@/lib/time";

const ACTION_LABELS: Record<string, string> = {
  "request.created": "Request created",
  "maintenance.raised": "Raised by a maintenance schedule",
  "request.updated": "Updated",
  "request.cancel_flag_raised": "Requester asked to cancel",
  "approval.info_requested": "More information asked of the requester",
  "approval.info_answered": "Requester answered",
  "request.editor_waiting": "Waiting for the editor",
  "request.editor_updated": "Updated by the editor",
  "request.editor_changed": "Editor changed",
  "request.resources_updated": "Resources updated",
  "approval.restarted": "Approval restarted",
  "request.cancel_flag_rejected": "Request to cancel rejected",
  "comment.reply": "Reply sent",
  "comment.note": "Note added",
  "comment.requester_message": "Requester replied",
  "task.created": "Task added",
  "task.updated": "Task updated",
  "task.deleted": "Task deleted",
  "worklog.added": "Time logged",
  "worklog.timer_started": "Timer started",
  "worklog.timer_stopped": "Timer stopped",
  "worklog.timer_discarded": "Timer stopped without logging time",
  "worklog.deleted": "Time entry deleted",
  "approval.submitted": "Sent for approval",
  "approval.approved": "Approved",
  "approval.rejected": "Rejected",
  "request.linked": "Request linked",
  "request.unlinked": "Request link removed",
  "request.release_linked": "Release linked",
  "request.release_unlinked": "Release link removed",
  "request.contract_linked": "Contract linked",
  "request.contract_unlinked": "Contract link removed",
  "request.merged_in": "Request merged in",
  "request.trashed": "Moved to trash",
  "automation.ran": "Automation ran",
  "automation.failed": "Automation failed",
  "request.restored": "Restored from trash",
  "sla.escalated": "SLA escalation",
  "problem.linked": "Linked to a problem",
  "problem.unlinked": "Unlinked from a problem",
  "change.linked": "Linked to a change",
  "change.unlinked": "Unlinked from a change",
  "asset.linked": "Asset linked",
  "asset.unlinked": "Asset unlinked",
  "request.duplicated": "Duplicated",
  "request.duplicated_from": "Created as a duplicate",
  "request.converted": "Converted",
  "checklist.added": "Checklist added",
  "checklist.done": "Checklist item done",
  "checklist.undone": "Checklist item reopened",
  "checklist.removed": "Checklist removed",
  "consumable.issued": "Consumable issued",
  "consumable.allocation_changed": "Consumable allocation changed",
  "request.shared": "Shared",
  "request.archived": "Archived",
  "follower.added": "Follower added",
  "follower.removed": "Follower removed",
  "technician.emailed": "Technician emailed",
  "request.unarchived": "Restored from archive",
  "request.unshared": "Sharing removed",
  "announcement.added": "Announcement added",
  "announcement.deleted": "Announcement deleted",
  "status.scheduled": "Status change scheduled",
  "status.schedule_cancelled": "Scheduled status change cancelled",
  "status.schedule_failed": "Scheduled status change not made",
};

const isDateLike = (s: string | null) => Boolean(s && /^\d{4}-\d{2}-\d{2}T/.test(s));

export async function HistoryTab({ requestId, timeZone }: { requestId: string; timeZone?: string }) {
  const entries = await db.auditLog.findMany({
    where: { entityType: "Request", entityId: requestId },
    orderBy: { createdAt: "desc" },
    take: 300,
    include: { actor: { select: { name: true } } },
  });
  const show = (v: string | null) => (v === null ? "empty" : isDateLike(v) ? formatDateTime(new Date(v), timeZone) : v);

  return (
    <ol className="space-y-3">
      {entries.map((e) => {
        const data = (e.changes ?? {}) as { changes?: FieldChange[]; reason?: string; rulesApplied?: string[]; source?: string; sla?: string; minutes?: number; level?: number; kind?: string; title?: string; name?: string; item?: string; value?: string; from?: string; to?: string; onBehalfOf?: string };
        return (
          <li key={e.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
            <div className="flex flex-wrap gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-700">{e.actorType === "system" ? "System" : (e.actor?.name ?? "Someone")}</span>
              <span>{ACTION_LABELS[e.action] ?? e.action}</span>
              <span>· {formatDateTime(e.createdAt, timeZone)}</span>
              {data.onBehalfOf ? <span>· on behalf of {data.onBehalfOf}</span> : null}
              {data.reason ? <span>· {data.reason}</span> : null}
            </div>
            {data.changes?.length ? (
              <ul className="mt-1 space-y-0.5">
                {data.changes.map((c, i) => (
                  <li key={i}>
                    <span className="text-slate-500">{c.label}:</span> <span className="line-through decoration-slate-300">{show(c.from)}</span> → <span>{show(c.to)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {e.action === "request.created" && (data.sla || data.source) ? (
              <div className="mt-1 text-xs text-slate-500">
                {data.source ? `Source: ${data.source}. ` : ""}
                {data.sla ? `SLA: ${data.sla}.` : ""}
              </div>
            ) : null}
            {data.rulesApplied?.length ? <div className="mt-1 text-xs text-slate-500">Business rules applied: {data.rulesApplied.join(", ")}</div> : null}
            {e.action === "sla.escalated" ? (
              <div className="mt-1 text-xs text-slate-500">
                {data.kind === "RESPONSE" ? "Response" : "Resolution"} level {data.level}
              </div>
            ) : null}
            {data.title ? <div className="mt-1 text-xs text-slate-500">{data.title}</div> : null}
            {e.action.startsWith("checklist.") && data.name ? (
              <div className="mt-1 text-xs text-slate-500">
                {data.name}
                {data.item ? `: ${data.item}` : ""}
                {data.value ? ` (${data.value})` : ""}
              </div>
            ) : null}
            {e.action === "request.converted" || e.action.startsWith("request.duplicated") ? (
              <div className="mt-1 text-xs text-slate-500">{[data.from && `From ${data.from}`, data.to && `to ${data.to}`].filter(Boolean).join(" ")}</div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
