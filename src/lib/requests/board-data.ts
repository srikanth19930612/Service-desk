// Phase 409: what the request board is drawn from: its columns for the grouping in the address,
// with their counts, and the cards of each. Both readers narrow the list's filter to the requests
// the person may view (requestWhereFor) themselves, whatever filter they are handed, so a column
// never counts or shows a request the list would refuse.
import type { Prisma } from "@/generated/prisma/client";
import { arrangeColumns, type BoardPrefs } from "@/lib/board-columns";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { BOARD_FIELD, BOARD_MOVE_RIGHT, BOARD_NONE, boardColumnsOf, type BoardBy, type BoardColumnDef, type BoardCount, type BoardMoveConfig, type BoardTarget, type BoardValue } from "./board";
import { requestBoardPrefsFor } from "./board-columns-store";
import type { RequestOptions } from "./options";
import { LIST_INCLUDE, requestOrderBy, type ListParams } from "./queries";
import { requestWhereFor, type ScopedUser } from "./scope";

/** The cards a column shows; the rest are a link to the list away. */
export const BOARD_PER_COLUMN = 25;

/** What the board and its tools (Group by, Manage columns) are drawn from. */
export type RequestBoardData = {
  by: BoardBy;
  /** The columns as this person arranged them: the pinned first, then their order. */
  columns: (BoardColumnDef & { pinned: boolean })[];
  prefs: BoardPrefs;
  /** Technicians, groups or sites with requests that got no column (BOARD_COLUMN_CAP). */
  leftOut: { columns: number; requests: number };
  /** Where a card may go, or null when this person may not move cards of this grouping. */
  targets: BoardTarget[] | null;
  /** What a status move may have to give first (grouped by status, and movable). */
  dialog: BoardMoveConfig | null;
};

/** The options of the request forms the board reads: its values and move targets. */
export type BoardOptions = Pick<RequestOptions, "status" | "priority" | "technician" | "group" | "site" | "closureCode">;

/** The list's filter, kept to the requests the person may view (none at all without the right). */
function viewable(user: ScopedUser, where: Prisma.RequestWhereInput): Prisma.RequestWhereInput {
  const scope = requestWhereFor(user, "view");
  return scope ? { AND: [scope, where] } : { id: "-" };
}

/** The requests in one column: the grouped field's value, or none of it. */
export function inBoardColumn(by: BoardBy, key: string): Prisma.RequestWhereInput {
  const value = key === BOARD_NONE ? null : key;
  switch (by) {
    case "status":
      return { statusId: key };
    case "priority":
      return { priorityId: value };
    case "technician":
      return { technicianId: value };
    case "group":
      return { groupId: value };
    case "site":
      return { siteId: value };
  }
}

const bySetupOrder = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };

/**
 * The values the columns can stand for. Statuses and priorities are Setup's active ones in their
 * order, then any the view's requests still hold though Setup has switched it off. Technicians,
 * groups and sites are those the view's requests have (`ids`), named from their records: the form
 * options leave out people and values no longer active, whose requests would have no column.
 */
async function boardValues(by: BoardBy, ids: string[], options: BoardOptions): Promise<BoardValue[]> {
  if (by === "status" || by === "priority") {
    const known: BoardValue[] = by === "status" ? options.status.map((s) => ({ id: s.value, label: s.label, completed: s.statusType === "COMPLETED" })) : options.priority.map((p) => ({ id: p.value, label: p.label }));
    const missing = ids.filter((id) => !known.some((k) => k.id === id));
    if (!missing.length) return known;
    const more: BoardValue[] =
      by === "status"
        ? (await db.status.findMany({ where: { id: { in: missing } }, ...bySetupOrder, select: { id: true, name: true, statusType: true } })).map((s) => ({ id: s.id, label: s.name, completed: s.statusType === "COMPLETED" }))
        : (await db.priority.findMany({ where: { id: { in: missing } }, ...bySetupOrder, select: { id: true, name: true } })).map((p) => ({ id: p.id, label: p.name }));
    return [...known, ...more];
  }
  if (!ids.length) return [];
  const named = { where: { id: { in: ids } }, select: { id: true, name: true } } as const;
  const rows = by === "technician" ? await db.user.findMany(named) : by === "group" ? await db.technicianGroup.findMany(named) : await db.site.findMany(named);
  return rows.map((r) => ({ id: r.id, label: r.name }));
}

/**
 * The board's columns for the list's filter (`where`) and the grouping in the address
 * (`params.by`), arranged as the person keeps them, with what a move may offer and ask.
 */
export async function loadRequestBoard(user: ScopedUser, where: Prisma.RequestWhereInput, params: ListParams, options: BoardOptions): Promise<RequestBoardData> {
  const by = params.by;
  const field = BOARD_FIELD[by];
  // One count per value of the grouped field. The field is one of five known columns (BOARD_FIELD).
  const grouped = (await db.request.groupBy({ by: [field] as ["statusId"], where: viewable(user, where), _count: { _all: true } })) as unknown as (Record<string, unknown> & { _count: { _all: number } })[];
  const counts: BoardCount[] = grouped.map((g) => ({ key: typeof g[field] === "string" ? (g[field] as string) : null, count: g._count._all }));
  const filter = params[field];
  const ids = [...new Set([...counts.flatMap((c) => (c.key ? [c.key] : [])), ...(filter && filter !== BOARD_NONE ? [filter] : [])])];
  const [values, prefs] = await Promise.all([boardValues(by, ids, options), requestBoardPrefsFor(user.id, by)]);
  const { columns, leftOut } = boardColumnsOf(by, counts, values, filter);

  // A move is offered only with the right it needs; each request is checked again when it is made.
  const targets: BoardTarget[] | null =
    scopeFor(user.grants, "requests", BOARD_MOVE_RIGHT[by]) === null
      ? null
      : by === "technician"
        ? options.technician.map((t) => ({ value: t.value, label: t.label, groups: t.groups }))
        : options[by].map((o) => ({ value: o.value, label: o.label }));

  let dialog: BoardMoveConfig | null = null;
  if (by === "status" && targets) {
    const [settings, closureRules, statuses] = await Promise.all([
      getSetting("requests"),
      getSetting("closureRules"),
      db.status.findMany({ where: { isActive: true }, select: { id: true, statusType: true, stopTimer: true } }),
    ]);
    const ask: BoardMoveConfig["ask"] = {};
    for (const s of statuses) {
      const completed = s.statusType === "COMPLETED";
      // As the request service asks (service.ts): on any status, or on one that stops the clock.
      const asksReason = settings.statusChangeReason === "ANY" || (settings.statusChangeReason === "ON_HOLD" && Boolean(s.stopTimer) && !completed);
      if (completed || asksReason) ask[s.id] = { completed, asksReason };
    }
    dialog = { ask, reasonRequired: settings.statusReasonRequired, closureCodes: options.closureCode, askAcknowledgement: closureRules.request.confirmAcknowledgement };
  }
  // The arrangement comes last: after the columns the view has are settled, so it only orders them.
  return { by, columns: arrangeColumns(columns, prefs), prefs, leftOut, targets, dialog };
}

/** Each column's first cards (BOARD_PER_COLUMN), in the columns' order, sorted as the address says. */
export function loadBoardCards(user: ScopedUser, where: Prisma.RequestWhereInput, params: Pick<ListParams, "sort" | "dir">, board: Pick<RequestBoardData, "by" | "columns">, perColumn = BOARD_PER_COLUMN) {
  const seen = viewable(user, where);
  return Promise.all(
    board.columns.map((c) =>
      db.request.findMany({
        where: { AND: [seen, inBoardColumn(board.by, c.key)] },
        include: LIST_INCLUDE,
        orderBy: requestOrderBy(params),
        take: perColumn,
      }),
    ),
  );
}
