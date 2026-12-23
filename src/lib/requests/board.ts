// Phase 409: the request board's grouping (the reference's "Group By"), its columns and what it
// can be sorted by. Pure, so the address parser, the board, the move and the tests share it.
import { isRequestComputedSort, REQUEST_SORTS } from "./sort";

/** What the board can be grouped by, as the menu names them. */
export const BOARD_BY = { status: "Status", priority: "Priority", technician: "Technician", group: "Group", site: "Site" } as const;
export type BoardBy = keyof typeof BOARD_BY;

/** The grouping in an address (`by`); anything else is the board's own, by status. */
export const boardByOf = (raw: unknown): BoardBy => (typeof raw === "string" && Object.hasOwn(BOARD_BY, raw) ? (raw as BoardBy) : "status");

/** The request field a grouping stands on; the list's filter of the same name narrows it. */
export const BOARD_FIELD = { status: "statusId", priority: "priorityId", technician: "technicianId", group: "groupId", site: "siteId" } as const satisfies Record<BoardBy, string>;

/** The column of requests without a value, as the list's filters name it. A status is never empty. */
export const BOARD_NONE = "none";
export const BOARD_NONE_LABEL = { priority: "Not set", technician: "Unassigned", group: "No group", site: "No site" } as const satisfies Record<Exclude<BoardBy, "status">, string>;

/**
 * The right a move between columns needs, as the list's bulk actions ask: a status, priority or
 * site is an edit, a technician or group is an assignment.
 */
export const BOARD_MOVE_RIGHT = { status: "edit", priority: "edit", site: "edit", technician: "assign", group: "assign" } as const satisfies Record<BoardBy, "edit" | "assign">;

/** The most named columns a grouping by technician, group or site shows (the fullest first). */
export const BOARD_COLUMN_CAP = 12;

/** How many requests of the view have a value (`key` null: none). */
export type BoardCount = { key: string | null; count: number };
/** A value a column can stand for, in the order the grouping lists its values. */
export type BoardValue = { id: string; label: string; completed?: boolean };
export type BoardColumnDef = { key: string; label: string; count: number; completed: boolean };

/**
 * The board's columns for a grouping.
 * - Status: every status in the order given; a completed one with nothing in it is left out, so
 *   open views stay narrow.
 * - Priority: every priority in the order given, then "Not set" when requests have none.
 * - Technician, group and site: only values that have requests, the fullest first (then by name),
 *   BOARD_COLUMN_CAP at most; `leftOut` says what was not given a column. The column of requests
 *   without a value comes first.
 * When the list is filtered on the grouped field (`filter`), only that column is shown.
 */
export function boardColumnsOf(by: BoardBy, counts: BoardCount[], values: BoardValue[], filter = ""): { columns: BoardColumnDef[]; leftOut: { columns: number; requests: number } } {
  const countOf = new Map(counts.map((c) => [c.key ?? BOARD_NONE, c.count]));
  const column = (v: BoardValue): BoardColumnDef => ({ key: v.id, label: v.label, count: countOf.get(v.id) ?? 0, completed: Boolean(v.completed) });
  const none: BoardColumnDef | null = by === "status" ? null : { key: BOARD_NONE, label: BOARD_NONE_LABEL[by], count: countOf.get(BOARD_NONE) ?? 0, completed: false };
  const nothingLeft = { columns: 0, requests: 0 };

  if (filter) {
    if (filter === BOARD_NONE) return { columns: none ? [none] : [], leftOut: nothingLeft };
    return { columns: values.filter((v) => v.id === filter).map(column), leftOut: nothingLeft };
  }
  if (by === "status") return { columns: values.map(column).filter((c) => !c.completed || c.count > 0), leftOut: nothingLeft };
  const first = none && none.count > 0 ? [none] : [];
  if (by === "priority") return { columns: [...values.map(column), ...first], leftOut: nothingLeft };

  const filled = values
    .map(column)
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "en", { sensitivity: "base", numeric: true }));
  const rest = filled.slice(BOARD_COLUMN_CAP);
  return { columns: [...first, ...filled.slice(0, BOARD_COLUMN_CAP)], leftOut: { columns: rest.length, requests: rest.reduce((n, c) => n + c.count, 0) } };
}

/**
 * What the board can be sorted by: the list's sorts the database makes itself. A sort worked out
 * per request (people, pick lists) would need every request of each column read first.
 */
export const BOARD_SORTS = Object.fromEntries(Object.entries(REQUEST_SORTS).filter(([key]) => !isRequestComputedSort(key))) as Record<string, { label: string; field: string; nullable?: boolean }>;

/** Per status id: whether it completes the request, and whether the settings ask for a reason on it. */
export type BoardStatusAsk = Record<string, { completed: boolean; asksReason: boolean }>;
/** What a status move on the board may have to give first: the status dialog is drawn from it. */
export type BoardMoveConfig = {
  /** Only the statuses that ask for something; a move to any other is sent as it is. */
  ask: BoardStatusAsk;
  reasonRequired: boolean;
  closureCodes: { value: string; label: string }[];
  /** Closure rule: ask whether the requester accepted the fix. */
  askAcknowledgement: boolean;
};

/** A value a card can be moved to. Technicians carry the groups they belong to. */
export type BoardTarget = { value: string; label: string; groups?: string[] };

/**
 * Where a card in column `current` may go: every other value, and "none" to clear one (never for
 * a status). A request that has a group goes only to a technician of that group, as on the
 * Activities board and in the request's own technician choice.
 */
export function boardMoveTargets(by: BoardBy, targets: BoardTarget[], current: string, groupId: string | null = null): BoardTarget[] {
  const named = targets.filter((t) => t.value !== BOARD_NONE && (by !== "technician" || !groupId || Boolean(t.groups?.includes(groupId))));
  const all = by === "status" ? named : [{ value: BOARD_NONE, label: BOARD_NONE_LABEL[by] }, ...named];
  return all.filter((t) => t.value !== current);
}
