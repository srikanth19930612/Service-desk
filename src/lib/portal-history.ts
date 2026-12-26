// A request's history as its requester sees it (the requester layout's History tab). Built from
// the same audit entries as the technicians' History tab, through an allow-list: only events a
// requester takes part in or can already see, and only changes to what the requester layout
// shows. Notes, time spent, automation, SLA escalations, links, drafts of the resolution and
// the like are never shown. Pure: the page and the tests share it.

import type { FieldChange } from "@/lib/requests/history";
import type { PortalProperty } from "@/lib/portal-request-page";

/** The events shown, and how they read. Approval events only where requesters see approvals. */
const ACTIONS: Record<string, string> = {
  "request.created": "Request raised",
  "request.updated": "Updated",
  "comment.reply": "Reply from the service desk",
  "comment.requester_message": "Message added",
  "request.cancel_flag_raised": "Asked to cancel",
  "request.cancel_flag_rejected": "Request to cancel declined",
  // Phase 399: the requester's own escalation (SLA escalations stay out).
  "request.escalated": "Escalated",
  "request.escalation_handled": "Escalation handled",
  "request.editor_waiting": "Waiting for the editor",
  "request.editor_updated": "Updated by the editor",
  "request.editor_changed": "Editor changed",
  "request.resources_updated": "Resource details updated",
};
const APPROVAL_ACTIONS: Record<string, string> = {
  "approval.submitted": "Sent for approval",
  "approval.approved": "Approved",
  "approval.rejected": "Rejected",
  "approval.restarted": "Approval restarted",
  "approval.delegated": "Approval delegated",
  "approval.delegation_taken_back": "Approval taken back",
  "approval.moved": "Approval moved to someone else",
  "approval.info_requested": "More information asked",
  "approval.info_answered": "Information given",
};

/** Each tracked field a requester may see a change of, by the property that shows it. */
const FIELD_PROPERTY: Record<string, PortalProperty> = {
  kind: "kind",
  requesterId: "requester",
  technicianId: "technician",
  groupId: "group",
  siteId: "site",
  departmentId: "department",
  statusId: "status",
  priorityId: "priority",
  impactId: "impact",
  urgencyId: "urgency",
  levelId: "level",
  modeId: "mode",
  categoryId: "category",
  subCategoryId: "subCategory",
  itemId: "item",
  slaId: "sla",
  resolutionDueAt: "dueBy",
  responseDueAt: "responseDueBy",
};
/** Shown whatever the layout: requesters see and may edit these. */
const ALWAYS = new Set(["subject", "description"]);

/** What a status's requester wording depends on. */
export type StatusWording = { name: string; systemKey: string | null; statusType: string; stopTimer: boolean };

/** Requester-friendly status wording. */
export function portalStatus(status: StatusWording) {
  if (status.systemKey === "resolved") return "Resolved: please confirm";
  if (status.statusType === "COMPLETED") return status.name;
  if (status.stopTimer) return "Waiting";
  return status.name;
}

/**
 * A recorded status name as the History shows it to requesters: as on the portal ("Waiting" for a
 * paused status), but a past change to Resolved keeps its name, as the portal's "please confirm" is a
 * prompt for now, not history. Phase 336: the portal edit form's refusal names statuses the same way.
 */
export function requesterStatusName(statuses: StatusWording[]): (name: string) => string {
  const byName = new Map(statuses.map((s) => [s.name, s]));
  return (name) => {
    const s = byName.get(name);
    return s && s.systemKey !== "resolved" ? portalStatus(s) : name;
  };
}

export type HistoryEntry = {
  id: string;
  action: string;
  actorType: string;
  actorId: string | null;
  actor: { name: string } | null;
  createdAt: Date;
  changes: unknown;
};

export type RequesterHistoryItem = { id: string; who: string; what: string; at: Date; changes: FieldChange[] };

export function requesterHistory(
  entries: HistoryEntry[],
  ctx: {
    viewerId: string;
    /** The requester layout's properties. */
    properties: readonly PortalProperty[];
    /** Whether the requester sees this request's approvals. */
    showApprovals: boolean;
    /** A status name as requesters see it (see portalStatus). */
    statusName: (name: string) => string;
  },
): RequesterHistoryItem[] {
  const fieldShown = (field: string) => ALWAYS.has(field) || (FIELD_PROPERTY[field] !== undefined && ctx.properties.includes(FIELD_PROPERTY[field]));
  const out: RequesterHistoryItem[] = [];
  for (const e of entries) {
    const what = ACTIONS[e.action] ?? (ctx.showApprovals ? APPROVAL_ACTIONS[e.action] : undefined);
    if (!what) continue;
    const data = (e.changes && typeof e.changes === "object" ? e.changes : {}) as { changes?: unknown };
    const changes = (Array.isArray(data.changes) ? (data.changes as FieldChange[]) : [])
      .filter((c) => c && typeof c.field === "string" && fieldShown(c.field))
      .map((c) => (c.field === "statusId" ? { ...c, from: c.from === null ? null : ctx.statusName(c.from), to: c.to === null ? null : ctx.statusName(c.to) } : c));
    // An update with nothing left to show is left out.
    if (e.action === "request.updated" && changes.length === 0) continue;
    const who = e.actorType === "system" ? "Service desk" : e.actorId === ctx.viewerId ? "You" : (e.actor?.name ?? "Service desk");
    out.push({ id: e.id, who, what, at: e.createdAt, changes });
  }
  return out;
}
