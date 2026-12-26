import Link from "next/link";
import { LazyDetails } from "@/components/lazy-details";
import { Button } from "@/components/ui";
import { db } from "@/lib/db";
import type { FieldChange } from "@/lib/requests/history";
import { changesOf, filterHistory, historyChoices, historyDays, HISTORY_RANGES, isHistoryFiltered, type HistoryFilter } from "@/lib/requests/history-view";
import { formatDateTime, formatTime, viewerTimeZone } from "@/lib/time";
import { historyDate } from "@/lib/history-values";
import { HistoryPeriod } from "./history-period";

const ACTION_LABELS: Record<string, string> = {
  "request.created": "Request created",
  "maintenance.raised": "Raised by a maintenance schedule",
  "request.updated": "Updated",
  "request.cancel_flag_raised": "Requester asked to cancel",
  "request.escalated": "Escalated by the requester",
  "request.escalation_handled": "Escalation handled",
  "request.escalated_by_technician": "Escalated by a technician",
  "request.technician_escalation_handled": "Escalation handled",
  "request.escalation_passed": "Escalated to the next manager",
  "request.rca_added": "RCA report uploaded",
  "email.undelivered": "Email did not arrive",
  "approval.info_requested": "More information asked of the requester",
  "approval.info_answered": "Requester answered",
  "request.editor_waiting": "Waiting for the editor",
  "request.editor_updated": "Updated by the editor",
  "request.editor_changed": "Editor changed",
  "request.resources_updated": "Resources updated",
  "privacy.erased": "Personal information erased",
  "request.delegated": "Technician away: request handed on",
  "approval.restarted": "Approval restarted",
  "approval.delegated": "Approval delegated",
  "approval.delegation_taken_back": "Approval taken back",
  "approval.moved": "Approval moved to someone else",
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
  "request.follow_up_of": "Raised by a late reply to a closed request",
  "request.follow_up_raised": "A late reply raised a new request",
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
  "resolution.files_added": "Files attached with the resolution",
  "attachment.removed": "Attachment removed",
  "attachment.added": "File attached",
  "comment.note_edited": "Note edited",
  "comment.note_deleted": "Note deleted",
};

const labelOf = (action: string) => ACTION_LABELS[action] ?? action;
const pill = "inline-block rounded-full bg-indigo-50 px-3 py-1 text-[0.75rem] font-bold text-indigo-700";
const RANGE_CHOICES = Object.entries(HISTORY_RANGES).map(([value, label]) => ({ value, label }));

/**
 * A request's History. Phase 243: as the reference shows it, the entries by day (newest first), each
 * with its time, what was done and who did it; filtered by operation or field (the ones this history
 * holds) and by period, from the address (`hop`, `hfield`, `hrange`, `hfrom`, `hto`).
 */
export async function HistoryTab({ requestId, number, timeZone, filter }: { requestId: string; number: number; timeZone?: string; filter: HistoryFilter }) {
  const zone = timeZone ?? viewerTimeZone();
  const entries = await db.auditLog.findMany({
    where: { entityType: "Request", entityId: requestId },
    orderBy: { createdAt: "desc" },
    take: 1000,
    include: { actor: { select: { name: true } } },
  });
  const items = entries.map((e) => ({ at: e.createdAt, action: e.action, changes: changesOf(e.changes), entry: e }));
  const choices = historyChoices(items, labelOf);
  const shown = filterHistory(items, filter, new Date(), zone);
  const days = historyDays(shown, zone);
  // Phase 276: only a whole date and time is shown as one (a subject can begin like a date).
  const show = (v: string | null) => {
    if (v === null) return "empty";
    const at = historyDate(v);
    return at ? formatDateTime(at, timeZone) : v;
  };

  // Addresses keep the tab and the other half of the filter.
  const base = `/requests/${number}`;
  const href = (f: HistoryFilter) => {
    const q = new URLSearchParams({ tab: "history" });
    for (const op of f.ops) q.append("hop", op);
    for (const field of f.fields) q.append("hfield", field);
    if (f.range !== "all") q.set("hrange", f.range);
    if (f.range === "custom" && f.from) q.set("hfrom", f.from);
    if (f.range === "custom" && f.to) q.set("hto", f.to);
    return `${base}?${q}`;
  };
  const fieldLabels = new Map([...choices.fields, ...choices.additional].map((c) => [c.value, c.label]));
  const chips = [
    ...filter.ops.map((op) => ({ key: `op-${op}`, label: labelOf(op), href: href({ ...filter, ops: filter.ops.filter((o) => o !== op) }) })),
    ...filter.fields.map((f) => ({ key: `field-${f}`, label: fieldLabels.get(f) ?? f, href: href({ ...filter, fields: filter.fields.filter((x) => x !== f) }) })),
  ];
  const picked = filter.ops.length + filter.fields.length;
  const group = (legend: string, name: "hop" | "hfield", list: { value: string; label: string }[], on: string[]) =>
    list.length ? (
      <fieldset className="mb-2">
        <legend className="px-1 pb-1 text-[0.75rem] font-semibold text-sd-muted">{legend}</legend>
        {list.map((c) => (
          <label key={c.value} className="flex items-center gap-2 rounded px-1 py-1 text-[0.8125rem] text-sd-text hover:bg-slate-50">
            <input type="checkbox" name={name} value={c.value} defaultChecked={on.includes(c.value)} />
            {c.label}
          </label>
        ))}
      </fieldset>
    ) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3" data-history-filter>
        {/* What was done or what changed: its own form, so a closed menu adds nothing to the page. */}
        <LazyDetails
          name="history-filter"
          className="relative"
          summary={<span className="inline-flex h-[2rem] items-center rounded border border-sd-input bg-white px-2.5 text-[0.8125rem] text-sd-text">{picked ? `Operations and fields (${picked})` : "Operations and fields"}</span>}
        >
          <form action={base} method="get" className="absolute left-0 z-30 mt-1 max-h-[24rem] w-72 overflow-y-auto rounded-xl border border-sd-border bg-white p-2 shadow-pop">
            <input type="hidden" name="tab" value="history" />
            {filter.range !== "all" ? <input type="hidden" name="hrange" value={filter.range} /> : null}
            {filter.range === "custom" && filter.from ? <input type="hidden" name="hfrom" value={filter.from} /> : null}
            {filter.range === "custom" && filter.to ? <input type="hidden" name="hto" value={filter.to} /> : null}
            {group("Operation", "hop", choices.ops, filter.ops)}
            {group("Fields", "hfield", choices.fields, filter.fields)}
            {group("Additional fields", "hfield", choices.additional, filter.fields)}
            <div className="sticky bottom-0 flex justify-end bg-white pt-1">
              <Button type="submit" className="h-7! px-3!">
                Apply
              </Button>
            </div>
          </form>
        </LazyDetails>
        <form action={base} method="get" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="tab" value="history" />
          {filter.ops.map((op) => (
            <input key={op} type="hidden" name="hop" value={op} />
          ))}
          {filter.fields.map((f) => (
            <input key={f} type="hidden" name="hfield" value={f} />
          ))}
          <HistoryPeriod range={filter.range} from={filter.from} to={filter.to} ranges={RANGE_CHOICES} />
        </form>
        {chips.map((c) => (
          <Link key={c.key} href={c.href} aria-label={`Remove the ${c.label} filter`} className="inline-flex h-6 items-center rounded-full border border-indigo-300 bg-indigo-50 px-3 text-[0.8rem] text-indigo-800 hover:bg-indigo-100">
            {c.label} ×
          </Link>
        ))}
        {isHistoryFiltered(filter) ? (
          <Link href={`${base}?tab=history`} className="text-[0.8125rem] text-indigo-700 hover:underline">
            Clear filters
          </Link>
        ) : null}
      </div>

      {days.length === 0 ? (
        <p className="text-sm text-sd-muted">{items.length ? "Nothing in the history matches the filter." : "No history yet."}</p>
      ) : null}

      {days.map((d) => (
        <div key={d.key} data-history-day={d.key}>
          <h3 id={`history-day-${d.key}`} className={pill}>
            {d.label}
          </h3>
          <ol aria-labelledby={`history-day-${d.key}`} className="mt-3 space-y-3">
            {d.items.map(({ entry: e, changes }) => {
              const data = (e.changes ?? {}) as { files?: string[]; reason?: string; rulesApplied?: string[]; source?: string; sla?: string; level?: number; kind?: string; title?: string; name?: string; item?: string; value?: string; from?: string; to?: string; onBehalfOf?: string; note?: string };
              return (
                <li key={e.id} data-history-entry={e.action} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm">
                  <time dateTime={e.createdAt.toISOString()} className="pt-px text-xs tabular-nums text-slate-500">
                    {formatTime(e.createdAt, zone)}
                  </time>
                  <div className="min-w-0">
                    <div className="flex flex-wrap gap-x-2 text-sm">
                      <span className="font-medium text-slate-800">{labelOf(e.action)}</span>
                      {data.onBehalfOf ? <span className="text-xs text-slate-500">· on behalf of {data.onBehalfOf}</span> : null}
                      {data.reason ? <span className="text-xs text-slate-500">· {data.reason}</span> : null}
                    </div>
                    {changes.length ? <Changes changes={changes} show={show} /> : null}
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
                    {e.action === "request.escalated" || e.action === "request.escalated_by_technician" || e.action === "request.escalation_passed" ? (
                      <div className="mt-1 text-xs text-slate-500">{data.to ? `Sent to ${data.to}` : "Sent to nobody: no escalation contacts, manager, technician or group to tell"}</div>
                    ) : null}
                    {(e.action === "email.undelivered" || e.action === "request.escalation_handled" || e.action === "request.technician_escalation_handled") && data.note ? <div className="mt-1 text-xs text-slate-500">{data.note}</div> : null}
                    {data.title ? <div className="mt-1 text-xs text-slate-500">{data.title}</div> : null}
                    {Array.isArray(data.files) && data.files.length ? <div className="mt-1 text-xs text-slate-500">{data.files.join(", ")}</div> : null}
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
                    <div className="mt-1 text-xs text-slate-500">Performed by {e.actorType === "system" ? "System" : (e.actor?.name ?? "Someone")}</div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}

function Changes({ changes, show }: { changes: FieldChange[]; show: (v: string | null) => string }) {
  return (
    <ul className="mt-1 space-y-0.5">
      {changes.map((c, i) => (
        <li key={i}>
          <span className="text-slate-500">{c.label}:</span> <span className="line-through decoration-slate-300">{show(c.from)}</span> → <span>{show(c.to)}</span>
        </li>
      ))}
    </ul>
  );
}
