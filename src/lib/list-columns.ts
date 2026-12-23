// The column choosers of the contract, maintenance, Activities, change, release, problem, project, project task and purchase order lists, and of the portal's request list (Phase 356): which columns each list
// can show, and each person's own choice of them, in the order they put them. The record's ID
// and name are always shown.
export type ListColumn = { key: string; label: string; default: boolean };

const MAINTENANCE_COMMON = {
  schedule: { key: "schedule", label: "Schedule Type", default: true },
  next: { key: "next", label: "Next schedule", default: true },
  state: { key: "state", label: "Maintenance State", default: true },
  created: { key: "created", label: "Created Time", default: true },
  priority: { key: "priority", label: "Priority", default: true },
  group: { key: "group", label: "Group", default: true },
  requester: { key: "requester", label: "Requester", default: false },
  lastRun: { key: "lastRun", label: "Last run", default: false },
  runs: { key: "runs", label: "Runs", default: false },
} satisfies Record<string, ListColumn>;
const off = (c: ListColumn): ListColumn => ({ ...c, default: false });

/** Every list with a chooser; the first columns of each are what it showed before it had one. */
export const LIST_COLUMN_SETS = {
  contracts: {
    path: "/contracts",
    always: "Contract ID and Name",
    columns: [
      { key: "activeFrom", label: "Active From", default: true },
      { key: "activeTill", label: "Active Till", default: true },
      { key: "status", label: "Status", default: true },
      { key: "vendor", label: "Contract Vendor", default: true },
      { key: "owner", label: "Owner", default: false },
      { key: "type", label: "Contract Type", default: false },
      { key: "value", label: "Value", default: false },
      { key: "created", label: "Created Time", default: false },
    ],
  },
  "maintenance.requests": {
    path: "/maintenance",
    always: "ID and Subject",
    columns: [
      MAINTENANCE_COMMON.created,
      MAINTENANCE_COMMON.schedule,
      MAINTENANCE_COMMON.next,
      MAINTENANCE_COMMON.state,
      MAINTENANCE_COMMON.requester,
      { key: "technician", label: "Technician", default: false },
      off(MAINTENANCE_COMMON.group),
      off(MAINTENANCE_COMMON.priority),
      MAINTENANCE_COMMON.lastRun,
      MAINTENANCE_COMMON.runs,
    ],
  },
  "maintenance.changes": {
    path: "/maintenance",
    always: "Maintenance ID and Title",
    columns: [
      MAINTENANCE_COMMON.schedule,
      MAINTENANCE_COMMON.next,
      MAINTENANCE_COMMON.state,
      MAINTENANCE_COMMON.created,
      { key: "technician", label: "Change Owner", default: true },
      MAINTENANCE_COMMON.priority,
      { key: "changeType", label: "Change Type", default: true },
      MAINTENANCE_COMMON.requester,
      off(MAINTENANCE_COMMON.group),
      MAINTENANCE_COMMON.lastRun,
      MAINTENANCE_COMMON.runs,
    ],
  },
  activities: {
    path: "/activities",
    always: "The activity, who created it and when, and Due By",
    columns: [
      { key: "status", label: "Status", default: true },
      { key: "priority", label: "Priority", default: true },
      { key: "group", label: "Group", default: false },
      { key: "owner", label: "Owner/Technician", default: false },
      { key: "scheduledEnd", label: "Scheduled End Time", default: false },
      { key: "scheduledStart", label: "Scheduled Start Time", default: false },
      { key: "site", label: "Site", default: false },
    ],
  },
  // The change and release List views (Phase 172): the reference's columns first, as it shows them.
  changes: {
    path: "/changes",
    always: "Change ID and Title",
    columns: [
      { key: "owner", label: "Change owner", default: true },
      { key: "category", label: "Category", default: true },
      { key: "priority", label: "Priority", default: true },
      { key: "changeType", label: "Change type", default: true },
      { key: "stage", label: "Stage", default: true },
      { key: "status", label: "Status", default: true },
      { key: "workflow", label: "Workflow", default: true },
      { key: "requester", label: "Change requester", default: false },
      { key: "manager", label: "Change manager", default: false },
      { key: "group", label: "Group", default: false },
      { key: "site", label: "Site", default: false },
      { key: "risk", label: "Risk", default: false },
      { key: "impact", label: "Impact", default: false },
      { key: "urgency", label: "Urgency", default: false },
      { key: "template", label: "Template", default: false },
      { key: "scheduledStart", label: "Scheduled start", default: false },
      { key: "scheduledEnd", label: "Scheduled end", default: false },
      { key: "created", label: "Created time", default: false },
      { key: "completed", label: "Completed time", default: false },
      // Phase 208: the reference's other columns that have a field here.
      { key: "approval", label: "Approval status", default: false },
      { key: "closureCode", label: "Closure code", default: false },
      { key: "item", label: "Item", default: false },
      { key: "maintenance", label: "Maintenance", default: false },
      { key: "nextReview", label: "Next review on", default: false },
      { key: "reason", label: "Reason for change", default: false },
      { key: "retrospective", label: "Retrospective", default: false },
      { key: "subCategory", label: "Sub category", default: false },
      { key: "uatScheduledStart", label: "UAT scheduled start", default: false },
      { key: "uatScheduledEnd", label: "UAT scheduled end", default: false },
      { key: "uatActualStart", label: "UAT actual start", default: false },
      { key: "uatActualEnd", label: "UAT actual end", default: false },
      { key: "releaseActualStart", label: "Release actual start", default: false },
      { key: "releaseActualEnd", label: "Release actual end", default: false },
    ],
  },
  releases: {
    path: "/releases",
    always: "Release ID and Title",
    columns: [
      { key: "type", label: "Type", default: true },
      { key: "stage", label: "Stage", default: true },
      { key: "status", label: "Status", default: true },
      { key: "priority", label: "Priority", default: true },
      { key: "engineer", label: "Release engineer", default: true },
      { key: "scheduledEnd", label: "Scheduled end", default: true },
      { key: "manager", label: "Release manager", default: false },
      { key: "requester", label: "Release requester", default: false },
      { key: "category", label: "Category", default: false },
      { key: "group", label: "Group", default: false },
      { key: "site", label: "Site", default: false },
      { key: "risk", label: "Risk", default: false },
      { key: "impact", label: "Impact", default: false },
      { key: "urgency", label: "Urgency", default: false },
      { key: "template", label: "Template", default: false },
      { key: "scheduledStart", label: "Scheduled start", default: false },
      { key: "created", label: "Created time", default: false },
      { key: "completed", label: "Completed time", default: false },
      // Phase 209: the reference's other columns that have a field here.
      { key: "closureCode", label: "Closure code", default: false },
      { key: "item", label: "Item", default: false },
      { key: "updated", label: "Last updated time", default: false },
      { key: "linked", label: "Linked release", default: false },
      { key: "reason", label: "Reason for change", default: false },
      { key: "subCategory", label: "Sub category", default: false },
      { key: "tasks", label: "Tasks", default: false },
    ],
  },
  // The problem List view (Phase 174): the reference's five columns first, then its others that have a field here.
  problems: {
    path: "/problems",
    always: "Problem ID and Title",
    columns: [
      { key: "reportedBy", label: "Reported by", default: true },
      { key: "technician", label: "Technician", default: true },
      { key: "category", label: "Category", default: true },
      { key: "priority", label: "Priority", default: true },
      { key: "status", label: "Status", default: true },
      { key: "approval", label: "Approval status", default: false },
      { key: "closed", label: "Closed date", default: false },
      { key: "closureCode", label: "Closure code", default: false },
      { key: "created", label: "Created date", default: false },
      { key: "due", label: "Due by date", default: false },
      { key: "group", label: "Group", default: false },
      { key: "impact", label: "Impact", default: false },
      { key: "item", label: "Item", default: false },
      { key: "knownError", label: "Known error", default: false },
      { key: "lifeCycle", label: "Life cycle", default: false },
      { key: "site", label: "Site", default: false },
      { key: "subCategory", label: "Sub category", default: false },
      { key: "template", label: "Template", default: false },
      { key: "updated", label: "Updated date", default: false },
      { key: "urgency", label: "Urgency", default: false },
      { key: "resolved", label: "Resolved date", default: false },
      // Phase 210: the reference's Changes, Requests and Tasks.
      { key: "changes", label: "Changes", default: false },
      { key: "requests", label: "Requests", default: false },
      { key: "tasks", label: "Tasks", default: false },
    ],
  },
  // The project List view (Phase 175): the reference's four columns first, then its others that have a field here.
  projects: {
    path: "/projects",
    always: "Project ID and Title",
    columns: [
      { key: "status", label: "Status", default: true },
      { key: "priority", label: "Priority", default: true },
      { key: "owner", label: "Project manager", default: true },
      { key: "code", label: "Project code", default: true },
      { key: "percent", label: "% completed", default: false },
      { key: "actualEnd", label: "Actual end", default: false },
      { key: "actualStart", label: "Actual start", default: false },
      { key: "createdBy", label: "Created by", default: false },
      { key: "created", label: "Created time", default: false },
      { key: "department", label: "Department", default: false },
      { key: "estimatedCost", label: "Estimated cost", default: false },
      { key: "estimatedHours", label: "Estimated hours", default: false },
      { key: "milestones", label: "Milestones", default: false },
      { key: "projectedEnd", label: "Projected end", default: false },
      { key: "requester", label: "Project requester", default: false },
      { key: "template", label: "Project template", default: false },
      { key: "type", label: "Project type", default: false },
      { key: "scheduleEnd", label: "Schedule end", default: false },
      { key: "scheduleStart", label: "Schedule start", default: false },
      { key: "site", label: "Site", default: false },
      { key: "tasks", label: "Tasks", default: false },
      { key: "updated", label: "Updated time", default: false },
      // Phase 211: the reference's Actual cost and Actual hours, as the project's page shows them.
      { key: "actualCost", label: "Actual cost", default: false },
      { key: "actualHours", label: "Actual hours", default: false },
    ],
  },
  // The purchase order List view (Phase 180): the reference's six columns first, then the order's other fields.
  purchases: {
    path: "/purchases",
    always: "PO # and Name",
    columns: [
      { key: "requestedBy", label: "Requested by", default: true },
      { key: "vendor", label: "Vendor", default: true },
      { key: "created", label: "Created date", default: true },
      { key: "requiredBy", label: "Required by", default: true },
      { key: "status", label: "Status", default: true },
      { key: "total", label: "Total cost", default: true },
      { key: "approvedBy", label: "Approved by", default: false },
      { key: "closed", label: "Closed date", default: false },
      { key: "costCenter", label: "Cost center", default: false },
      { key: "expected", label: "Expected date", default: false },
      { key: "glCode", label: "GL code", default: false },
      // Phase 266: the reference's item-level cost center and GL code (the lines', each once).
      { key: "itemCostCenter", label: "Item cost center", default: false },
      { key: "itemGlCode", label: "Item GL code", default: false },
      { key: "ordered", label: "Ordered date", default: false },
      { key: "owner", label: "Owner", default: false },
      { key: "request", label: "Service request", default: false },
      { key: "site", label: "Site", default: false },
      { key: "updated", label: "Updated date", default: false },
    ],
  },
  // A project's Tasks tab in its List view (Phase 182): the reference's three columns first, then its
  // others that have a field here (not its ID or maintenance). Task template: Phase 187; Worklog
  // timer (who is timing the task): Phase 235.
  projectTasks: {
    path: "/projects/[id]",
    always: "Task title",
    columns: [
      { key: "status", label: "Status", default: true },
      { key: "priority", label: "Priority", default: true },
      { key: "owner", label: "Owner", default: true },
      { key: "percent", label: "% completed", default: false },
      { key: "actualEnd", label: "Actual end", default: false },
      { key: "actualStart", label: "Actual start", default: false },
      { key: "cost", label: "Additional cost", default: false },
      { key: "createdBy", label: "Created by", default: false },
      { key: "created", label: "Created date", default: false },
      { key: "group", label: "Group", default: false },
      { key: "milestone", label: "Milestone", default: false },
      { key: "scheduledEnd", label: "Scheduled end", default: false },
      { key: "scheduledStart", label: "Scheduled start", default: false },
      { key: "taskType", label: "Task type", default: false },
      { key: "template", label: "Task template", default: false },
      { key: "worklogTimer", label: "Worklog timer", default: false },
    ],
  },
  // A project's Milestones tab in its List view (Phase 191): the reference keeps Title, Status and
  // Priority and offers the rest (not its Milestone ID: milestones have no number here). Schedule end
  // and the Tasks ring stay on by default, as the List view showed them since Phase 176.
  projectMilestones: {
    path: "/projects/[id]",
    always: "Title, Status and Priority",
    columns: [
      { key: "owner", label: "Owned by", default: true },
      { key: "scheduleEnd", label: "Schedule end", default: true },
      { key: "tasks", label: "Tasks", default: true },
      { key: "actualEnd", label: "Actual end", default: false },
      { key: "actualHours", label: "Actual hours", default: false },
      { key: "actualStart", label: "Actual start", default: false },
      { key: "createdBy", label: "Created by", default: false },
      { key: "created", label: "Created time", default: false },
      { key: "estimatedHours", label: "Estimated hours", default: false },
      { key: "order", label: "Milestone order", default: false },
      { key: "projectedEnd", label: "Projected end", default: false },
      { key: "scheduleStart", label: "Schedule start", default: false },
    ],
  },
  "maintenance.tasks": {
    path: "/maintenance",
    always: "Maintenance ID and Title",
    columns: [
      MAINTENANCE_COMMON.schedule,
      MAINTENANCE_COMMON.next,
      MAINTENANCE_COMMON.state,
      MAINTENANCE_COMMON.priority,
      { key: "technician", label: "Owner", default: true },
      MAINTENANCE_COMMON.group,
      off(MAINTENANCE_COMMON.created),
      MAINTENANCE_COMMON.lastRun,
      MAINTENANCE_COMMON.runs,
    ],
  },
  // Phase 356: the portal's request list (a requester's own choice, as on the console's lists). These
  // are what every requester already sees of a request: the list's four columns until now, then the
  // request type, last update and template. The properties an admin adds to the requester's request
  // page are offered after them (portal-request-list.ts), as a list's additional fields are.
  portalRequests: {
    path: "/portal/requests",
    always: "ID and Subject",
    columns: [
      { key: "requester", label: "Requester", default: true },
      { key: "technician", label: "Technician", default: true },
      { key: "status", label: "Status", default: true },
      { key: "createdAt", label: "Created", default: true },
      { key: "kind", label: "Request type", default: false },
      { key: "lastActivityAt", label: "Last updated", default: false },
      { key: "template", label: "Template", default: false },
    ],
  },
  // Phase 407: the CMDB list. Its first five columns are what it showed before it had a chooser.
  cmdb: {
    path: "/cmdb",
    always: "Name and the row's actions",
    columns: [
      { key: "type", label: "CI type", default: true },
      { key: "state", label: "State", default: true },
      { key: "asset", label: "Asset", default: true },
      { key: "owner", label: "Owner", default: true },
      { key: "relationships", label: "Relationships", default: true },
      { key: "description", label: "Description", default: false },
      { key: "managedBy", label: "Managed by", default: false },
      { key: "site", label: "Site", default: false },
      { key: "created", label: "Created", default: false },
      { key: "updated", label: "Updated", default: false },
    ],
  },
  // Phase 408: the solution list's table layout (its rows stay the default and have no chooser).
  // The first six are the reference's columns.
  solutions: {
    path: "/solutions",
    always: "Solution ID and Title",
    columns: [
      { key: "topic", label: "Topic", default: true },
      { key: "sharedTo", label: "Shared to", default: true },
      { key: "visibility", label: "Visibility", default: true },
      { key: "status", label: "Status", default: true },
      { key: "helpful", label: "Helpful", default: true },
      { key: "comments", label: "Comments", default: true },
      { key: "author", label: "Author", default: false },
      { key: "views", label: "Views", default: false },
      { key: "reviewAt", label: "Review date", default: false },
      { key: "created", label: "Created", default: false },
      { key: "updated", label: "Updated", default: false },
    ],
  },
} satisfies Record<string, { path: string; always: string; columns: ListColumn[] }>;

export type ColumnList = keyof typeof LIST_COLUMN_SETS;
export const isColumnList = (v: unknown): v is ColumnList => typeof v === "string" && Object.hasOwn(LIST_COLUMN_SETS, v);

/**
 * The list's columns, as the keys `chosen` picks. Phase 215: `extra` are the list's additional
 * fields (list-fields.ts), offered after its own columns while they are active in Setup.
 */
export function columnsOf(list: ColumnList, extra: ListColumn[] = []): ListColumn[] {
  return [...LIST_COLUMN_SETS[list].columns, ...extra];
}

/** The keys of `picked` the list offers, once each, in the order given. */
function offered(list: ColumnList, picked: unknown[], extra: ListColumn[] = []): string[] {
  const keys = new Set(columnsOf(list, extra).map((c) => c.key));
  return [...new Set(picked.filter((k): k is string => typeof k === "string" && keys.has(k)))];
}

/**
 * The columns a person sees, in the order they put them. `saved` is their whole stored choice; a
 * list they never chose for shows its defaults, and keys no longer offered are ignored (an
 * additional field switched off in Setup drops out until it is back). Choosing no column at all is
 * allowed: the ID and name are always there.
 */
export function chosenColumns(list: ColumnList, saved: unknown, extra: ListColumn[] = []): ListColumn[] {
  const mine = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>)[list] : undefined;
  if (!Array.isArray(mine)) return columnsOf(list, extra).filter((c) => c.default);
  const byKey = new Map(columnsOf(list, extra).map((c) => [c.key, c]));
  return offered(list, mine, extra).map((k) => byKey.get(k)!);
}

/** The chooser's rows: the shown columns in their order, then the others in the list's order. */
export function chooserColumns(list: ColumnList, shown: ListColumn[], extra: ListColumn[] = []): ListColumn[] {
  const on = new Set(shown.map((c) => c.key));
  return [...shown, ...columnsOf(list, extra).filter((c) => !on.has(c.key))];
}

/** The stored choice with one list changed: `picked` kept to what it offers (in its order), or null to go back to its defaults. */
export function withColumns(saved: unknown, list: ColumnList, picked: string[] | null, extra: ListColumn[] = []): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const [k, v] of Object.entries(saved)) if (isColumnList(k) && Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === "string");
  }
  if (picked === null) delete out[list];
  else out[list] = offered(list, picked, extra);
  return out;
}
