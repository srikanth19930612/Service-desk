// Columns the request list can show, and the query-string form of a list (for saved views).
// ID and subject are always shown; the rest can be switched off or on. Phase 216: and the request's
// additional fields (`cf.<key>`), after the list's own, while they are active.
import { COLUMN_SEARCH, columnSearchParam, fieldSearchParam, parseListParams, type ListParams } from "./queries";

export const LIST_COLUMNS = [
  { key: "requester", label: "Requester", default: true },
  { key: "technician", label: "Technician", default: true },
  { key: "group", label: "Group", default: true },
  { key: "status", label: "Status", default: true },
  { key: "priority", label: "Priority", default: false },
  { key: "dueBy", label: "Due by", default: true },
  { key: "created", label: "Created", default: true },
  { key: "category", label: "Category", default: false },
  { key: "site", label: "Site", default: false },
  { key: "lastActivity", label: "Last activity", default: false },
  // Phase 229: the reference's other columns that have something behind them here (list-cells.ts).
  { key: "responseDue", label: "Response due date", default: false },
  { key: "responded", label: "Responded time", default: false },
  { key: "resolved", label: "Resolved time", default: false },
  { key: "completed", label: "Completed time", default: false },
  { key: "createdBy", label: "Created by", default: false },
  { key: "department", label: "Department", default: false },
  { key: "requestType", label: "Request type", default: false },
  { key: "mode", label: "Mode", default: false },
  { key: "level", label: "Level", default: false },
  { key: "impact", label: "Impact", default: false },
  { key: "urgency", label: "Urgency", default: false },
  { key: "subCategory", label: "Sub category", default: false },
  { key: "item", label: "Item", default: false },
  { key: "serviceCategory", label: "Service category", default: false },
  { key: "template", label: "Template", default: false },
  { key: "sla", label: "SLA", default: false },
  { key: "approvalStatus", label: "Approval status", default: false },
  { key: "editor", label: "Editor", default: false },
  { key: "lastUpdatedBy", label: "Last updated by", default: false },
  { key: "maintenance", label: "Maintenance", default: false },
  { key: "project", label: "Project ID", default: false },
  { key: "totalCost", label: "Total cost", default: false },
  { key: "linkedTo", label: "Linked requests", default: false },
  // Phase 230: the tasks done and who is working on the request (worklog-timer.ts).
  { key: "tasks", label: "Tasks", default: false },
  { key: "worklogTimer", label: "Worklog timer", default: false },
] as const;
/** One of the list's own columns. */
export type OwnColumnKey = (typeof LIST_COLUMNS)[number]["key"];
/** Phase 216: an additional field's column. */
export type FieldColumnKey = `cf.${string}`;
export type ColumnKey = OwnColumnKey | FieldColumnKey;

const KEYS = new Set<string>(LIST_COLUMNS.map((c) => c.key));
const FIELD_COLUMN = /^cf\.[a-z][a-z0-9_]{0,39}$/;
export const isFieldColumn = (k: string): k is FieldColumnKey => FIELD_COLUMN.test(k);
export const DEFAULT_COLUMNS: ColumnKey[] = LIST_COLUMNS.filter((c) => c.default).map((c) => c.key);

/**
 * Columns from `col` query values: the list's own in their fixed order, then additional fields in
 * the order given (at most 20; the page leaves out those no longer active). Unknown keys are dropped.
 */
export function parseColumns(raw: string | string[] | undefined): ColumnKey[] {
  const values = (Array.isArray(raw) ? raw : raw ? raw.split(",") : []).map((k) => k.trim());
  const asked = new Set(values.filter((k) => KEYS.has(k)));
  const fields = [...new Set(values.filter(isFieldColumn))].slice(0, 20);
  if (asked.size === 0 && fields.length === 0) return DEFAULT_COLUMNS;
  return [...LIST_COLUMNS.filter((c) => asked.has(c.key)).map((c) => c.key), ...fields];
}

const sameAsDefault = (cols: ColumnKey[]) => cols.length === DEFAULT_COLUMNS.length && cols.every((c, i) => c === DEFAULT_COLUMNS[i]);

/** Query string (with leading "?" when not empty) for list params plus a patch and columns. */
export function listQuery(p: ListParams, patch: Partial<ListParams> = {}, cols: ColumnKey[] = DEFAULT_COLUMNS) {
  const m = { ...p, ...patch };
  const out = new URLSearchParams();
  if (m.view !== "open") out.set("view", m.view);
  if (m.range) out.set("range", m.range);
  if (m.range === "custom" && m.from) out.set("from", m.from);
  if (m.range === "custom" && m.to) out.set("to", m.to);
  if (m.adv?.conditions.length) out.set("adv", JSON.stringify(m.adv));
  if (m.due) out.set("due", m.due);
  for (const key of COLUMN_SEARCH) if (m.cs?.[key]) out.set(columnSearchParam(key), m.cs[key]!);
  for (const [key, v] of Object.entries(m.csf ?? {})) if (v) out.set(fieldSearchParam(key), v);
  if (m.q) out.set("q", m.q);
  if (m.statusId) out.set("status", m.statusId);
  if (m.priorityId) out.set("priority", m.priorityId);
  if (m.groupId) out.set("group", m.groupId);
  if (m.technicianId) out.set("technician", m.technicianId);
  if (m.kind) out.set("kind", m.kind);
  if (m.templateId) out.set("template", m.templateId);
  if (m.serviceCategoryId) out.set("service", m.serviceCategoryId);
  if (m.sort) {
    out.set("sort", m.sort);
    out.set("dir", m.dir);
  }
  if (m.page > 1) out.set("page", String(m.page));
  if (m.size !== 25) out.set("size", String(m.size));
  if (m.layout !== "list") out.set("layout", m.layout);
  if (m.open) out.set("open", String(m.open));
  if (!sameAsDefault(cols)) for (const c of cols) out.append("col", c);
  const s = out.toString();
  return s ? `?${s}` : "";
}

/**
 * Normalises a query string for storing in a saved view: parsed by the list's own parser,
 * so a stored view can only ever hold filters the list understands. Page is dropped.
 */
export function normaliseViewQuery(query: string) {
  const sp = new URLSearchParams(query.replace(/^\?/, ""));
  const obj: Record<string, string | string[]> = {};
  for (const key of new Set(sp.keys())) {
    const all = sp.getAll(key);
    obj[key] = all.length > 1 ? all : all[0];
  }
  const p = parseListParams(obj);
  const cols = parseColumns(obj.col);
  return { params: listQuery({ ...p, page: 1 }).replace(/^\?/, ""), columns: sameAsDefault(cols) ? [] : cols };
}
