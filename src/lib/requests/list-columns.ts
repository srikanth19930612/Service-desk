// Columns the request list can show, and the query-string form of a list (for saved views).
// ID and subject are always shown; the rest can be switched off or on.
import { COLUMN_SEARCH, columnSearchParam, parseListParams, type ListParams } from "./queries";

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
] as const;
export type ColumnKey = (typeof LIST_COLUMNS)[number]["key"];

const KEYS = new Set<string>(LIST_COLUMNS.map((c) => c.key));
export const DEFAULT_COLUMNS: ColumnKey[] = LIST_COLUMNS.filter((c) => c.default).map((c) => c.key);

/** Columns from `col` query values, in the fixed order; unknown keys are dropped. */
export function parseColumns(raw: string | string[] | undefined): ColumnKey[] {
  const asked = new Set((Array.isArray(raw) ? raw : raw ? raw.split(",") : []).filter((k) => KEYS.has(k)));
  if (asked.size === 0) return DEFAULT_COLUMNS;
  return LIST_COLUMNS.filter((c) => asked.has(c.key)).map((c) => c.key);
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
