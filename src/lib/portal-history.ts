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
