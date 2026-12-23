// Phase 229: the request list's columns after its first ten (list-columns.ts), as the reference's
// column chooser offers them: what each reads and the text it shows. Pure; the server reads the
// rows (list-cells-data.ts) only for the columns shown and the page's requests.
import type { SortValue } from "@/lib/list-table";
import { formatDateTime } from "@/lib/time";
import type { RequestLookedUpSort } from "./sort";

/** The columns shown as plain text, read here rather than with the list's own query. */
export const CELL_COLUMNS = [
  "responseDue",
  "responded",
  "resolved",
  "completed",
  "createdBy",
  "department",
  "customer",
  "serviceContract",
  "requestType",
  "mode",
  "level",
  "impact",
  "urgency",
  "subCategory",
  "item",
  "serviceCategory",
  "template",
  "sla",
  "approvalStatus",
  "editor",
  "lastUpdatedBy",
  "maintenance",
  "project",
  "totalCost",
  "linkedTo",
] as const;
export type CellColumn = (typeof CELL_COLUMNS)[number];
export const isCellColumn = (k: string): k is CellColumn => (CELL_COLUMNS as readonly string[]).includes(k);

/** Dates the request keeps, shown in its site's time zone. */
const DATE_CELLS = { responseDue: "responseDueAt", responded: "firstRespondedAt", resolved: "resolvedAt", completed: "closedAt" } as const;
type DateCell = keyof typeof DATE_CELLS;
const isDateCell = (k: CellColumn): k is DateCell => Object.hasOwn(DATE_CELLS, k);

/** The name of a record the request points to (the relation has the column's name). */
const NAMED_CELLS = ["createdBy", "department", "customer", "serviceContract", "requestType", "mode", "level", "impact", "urgency", "subCategory", "item", "sla", "editor"] as const;
type NamedCell = (typeof NAMED_CELLS)[number];
const isNamedCell = (k: CellColumn): k is NamedCell => (NAMED_CELLS as readonly string[]).includes(k);

/** Kept in another table and looked up per request, as the sorts of the same name (sort-ids.ts). */
const LOOKED_UP_CELLS = ["lastUpdatedBy", "maintenance", "project", "totalCost"] as const;
export const isLookedUpCell = (k: CellColumn): k is RequestLookedUpSort => (LOOKED_UP_CELLS as readonly string[]).includes(k);

/** As the request's page says it; nothing while the request has no approvals. */
export const APPROVAL_STATUS_TEXT: Record<string, string | null> = { NOT_CONFIGURED: null, PENDING: "Pending approval", APPROVED: "Approved", REJECTED: "Rejected" };

/** What the columns read from the request (the relations only for the columns shown). */
export function cellSelect(shown: readonly CellColumn[]): Record<string, unknown> {
  const select: Record<string, unknown> = { id: true, site: { select: { timeZone: true } } };
  for (const k of shown) {
    if (isDateCell(k)) select[DATE_CELLS[k]] = true;
    else if (isNamedCell(k)) select[k] = { select: { name: true } };
    else if (k === "template" || k === "serviceCategory") select.template = { select: { name: true, serviceCategory: { select: { name: true } } } };
    else if (k === "approvalStatus") select.approvalStatus = true;
    else if (k === "linkedTo") select.parentLink = { select: { to: { select: { number: true, kind: true } } } };
  }
  return select;
}

/** A request as cellSelect reads it. */
export type CellSource = {
  id: string;
  site?: { timeZone: string | null } | null;
  responseDueAt?: Date | null;
  firstRespondedAt?: Date | null;
  resolvedAt?: Date | null;
  closedAt?: Date | null;
  approvalStatus?: string;
  template?: { name: string; serviceCategory?: { name: string } | null } | null;
  parentLink?: { to: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" } } | null;
} & Partial<Record<NamedCell, { name: string } | null>>;

/** How the page writes a request's reference, a project's and an amount. */
export type CellFormat = {
  ref: (r: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" }) => string;
  projectRef: (n: number) => string;
  money: (amount: number) => string;
};

/** A column's text for one request, or null when it has none (the table shows a dash). */
export function cellText(key: CellColumn, row: CellSource, looked: SortValue | undefined, format: CellFormat): string | null {
  if (isDateCell(key)) {
    const at = row[DATE_CELLS[key]];
    return at ? formatDateTime(at, row.site?.timeZone ?? undefined) : null;
  }
  if (isNamedCell(key)) return row[key]?.name?.trim() || null;
  if (key === "template") return row.template?.name?.trim() || null;
  if (key === "serviceCategory") return row.template?.serviceCategory?.name?.trim() || null;
  if (key === "approvalStatus") return row.approvalStatus ? (APPROVAL_STATUS_TEXT[row.approvalStatus] ?? null) : null;
  if (key === "linkedTo") return row.parentLink ? format.ref(row.parentLink.to) : null;
  if (looked === null || looked === undefined || looked === "") return null;
  if (key === "project") return typeof looked === "number" ? format.projectRef(looked) : null;
  if (key === "totalCost") return typeof looked === "number" ? format.money(looked) : null;
  return String(looked);
}
