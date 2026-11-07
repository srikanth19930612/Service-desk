// The column choosers of the contract and maintenance lists: which columns each list can show,
// and each person's own choice of them. The record's ID and name are always shown. The columns
// keep the order set here; a person only switches them on and off.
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
} satisfies Record<string, { path: string; always: string; columns: ListColumn[] }>;

export type ColumnList = keyof typeof LIST_COLUMN_SETS;
export const isColumnList = (v: unknown): v is ColumnList => typeof v === "string" && Object.hasOwn(LIST_COLUMN_SETS, v);

/** The list's columns, as the keys `chosen` picks. */
export function columnsOf(list: ColumnList): ListColumn[] {
  return LIST_COLUMN_SETS[list].columns;
}

/**
 * The columns a person sees, in the list's order. `saved` is their whole stored choice; a list
 * they never chose for shows its defaults, and keys no longer offered are ignored. Choosing no
 * column at all is allowed: the ID and name are always there.
 */
export function chosenColumns(list: ColumnList, saved: unknown): ListColumn[] {
  const mine = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>)[list] : undefined;
  if (!Array.isArray(mine)) return columnsOf(list).filter((c) => c.default);
  return columnsOf(list).filter((c) => mine.includes(c.key));
}

/** The stored choice with one list changed: `picked` kept to what it offers, or null to go back to its defaults. */
export function withColumns(saved: unknown, list: ColumnList, picked: string[] | null): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const [k, v] of Object.entries(saved)) if (isColumnList(k) && Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === "string");
  }
  if (picked === null) delete out[list];
  else out[list] = columnsOf(list).filter((c) => picked.includes(c.key)).map((c) => c.key);
  return out;
}
