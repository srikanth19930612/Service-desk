import { ChevronDown, Pin, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { ActionForm } from "@/components/action-form";
import { listToolButton, menuItem } from "@/components/screens";
import { SortableTable } from "@/components/sortable-table";
import { cx } from "@/components/ui";
import { BOARD_BY, BOARD_COLUMN_CAP, BOARD_NONE, boardMoveTargets, type BoardBy, type BoardColumnDef } from "@/lib/requests/board";
import { BOARD_PER_COLUMN, loadBoardCards, type RequestBoardData } from "@/lib/requests/board-data";
import { isOverdueNow, type ListParams } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import type { ScopedUser } from "@/lib/requests/scope";
import { formatDateTime } from "@/lib/time";
import { ColumnSearch } from "../activities/activity-board";
import { moveBoardCardAction, saveRequestBoardColumnsAction } from "./actions";
import { BoardMoveButton, BoardStatusMoves } from "./board-move";

/** A column's width and the gap between columns, in rem: a pinned column stands that far in. */
const COLUMN_REM = 18.5;
const GAP_REM = 0.75;

/** Column tints, in turn: a colour per column so the board reads at a glance. */
const TINTS = ["oklch(60% 0.19 258)", "oklch(72% 0.17 65)", "oklch(58% 0.23 300)", "oklch(64% 0.16 155)", "oklch(66% 0.2 350)", "oklch(65% 0.13 185)"];
const DONE_TINT = "oklch(64% 0.16 155)";
const NONE_TINT = "oklch(62% 0.02 260)";

const iconTool = "inline-flex h-[2rem] w-[2rem] cursor-pointer list-none items-center justify-center rounded border border-sd-input bg-white text-slate-600 hover:bg-slate-50 [&::-webkit-details-marker]:hidden";
const moveButton = "rounded-[0.5rem] bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100";

/** The list filter that shows one column's requests ("none" for those without a value, as the filter panel has it). */
function columnFilter(by: BoardBy, key: string): Partial<ListParams> {
  switch (by) {
    case "status":
      return { statusId: key };
    case "priority":
      return { priorityId: key };
    case "technician":
      return { technicianId: key };
    case "group":
      return { groupId: key };
    case "site":
      return { siteId: key };
  }
}

/**
 * The reference's "Group By" and its column settings, beside the board's period and layout
 * controls. The grouping is part of the address (`by`), so it stays through paging, a change of
 * period, the filters and a saved view; the arrangement is the person's own, per grouping.
 */
export function RequestBoardTools({ board, hrefFor }: { board: RequestBoardData; hrefFor: (by: BoardBy) => string }) {
  const arranged = board.prefs.order.length > 0 || board.prefs.pinned.length > 0;
  return (
    <>
      <details data-menu="group-by" className="relative">
        <summary
          title="Group by"
          aria-label={`Group by: ${BOARD_BY[board.by]}`}
          className="flex h-[2rem] cursor-pointer list-none items-center gap-1.5 rounded border border-sd-input bg-white px-2.5 text-[0.8667rem] text-slate-700 [&::-webkit-details-marker]:hidden"
        >
          <span className="text-sd-muted">Group by</span>
          <span className="font-medium">{BOARD_BY[board.by]}</span>
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        </summary>
        <nav aria-label="Group by" className="absolute right-0 z-30 mt-1 w-48 rounded-md border border-sd-border bg-white py-1 shadow-lg">
          {(Object.keys(BOARD_BY) as BoardBy[]).map((k) => (
            <Link key={k} href={hrefFor(k)} aria-current={k === board.by ? "true" : undefined} className={cx(menuItem, k === board.by && "font-semibold")}>
              {BOARD_BY[k]}
            </Link>
          ))}
        </nav>
      </details>
      <details data-menu="board-columns" className="relative">
        <summary title="Manage columns" aria-label="Manage columns" className={cx(iconTool, arranged && "border-indigo-300 bg-indigo-50 text-indigo-700")}>
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
        </summary>
        <div className="absolute right-0 z-30 mt-1 w-80 rounded-md border border-sd-border bg-white p-3 text-[0.8667rem] shadow-lg">
          <p className="mb-2 font-semibold">Manage columns: {BOARD_BY[board.by]}</p>
          {board.columns.length ? (
            <ActionForm action={saveRequestBoardColumnsAction.bind(null, board.by)} hideSubmit className="space-y-1">
              <ColumnSearch label={`Search ${BOARD_BY[board.by].toLowerCase()} columns`} />
              <SortableTable
                head={["Column", "Pin"]}
                rows={board.columns.map((c) => ({
                  key: c.key,
                  label: c.label,
                  cells: [
                    <span key="n" className="flex items-center justify-between gap-2">
                      <input type="hidden" name="key" value={c.key} />
                      {c.label}
                      <span className="rounded-full bg-slate-100 px-1.5 text-xs tabular-nums text-slate-600">{c.count}</span>
                    </span>,
                    <input key="p" type="checkbox" name="pinned" value={c.key} defaultChecked={c.pinned} aria-label={`Pin ${c.label}`} />,
                  ],
                }))}
              />
              <p className="text-xs text-sd-muted">Pinned columns come first and stay in view while the others scroll. Kept for you, for this grouping.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className={listToolButton}>Save</button>
                <button name="op" value="reset" className={listToolButton}>
                  Reset
                </button>
              </div>
            </ActionForm>
          ) : (
            <p className="text-sd-muted">There are no columns to arrange in this view.</p>
          )}
        </div>
      </details>
    </>
  );
}

/** A grouping's values, as one and as many. */
const VALUE_NOUN: Record<BoardBy, [string, string]> = { status: ["status", "statuses"], priority: ["priority", "priorities"], technician: ["technician", "technicians"], group: ["group", "groups"], site: ["site", "sites"] };

/**
 * The request list as a board: a column per value of the grouping (status unless the address says
 * otherwise), with the same scope, filters and sort as the list. Moving a card changes that one
 * field through the request service, so the life cycle, closure rules, history and SLA pauses
 * apply exactly as they do on the request.
 */
export async function RequestBoard({
  user,
  board,
  where,
  params,
  settings,
  listHref,
}: {
  /** Whose board it is: the cards are read within what they may view. */
  user: ScopedUser;
  board: RequestBoardData;
  where: Prisma.RequestWhereInput;
  params: ListParams;
  settings: { incidentPrefix: string; servicePrefix: string };
  /** The list narrowed to one column's requests. */
  listHref: (filter: Partial<ListParams>) => string;
}) {
  const { by, columns, leftOut, targets } = board;
  const cards = await loadBoardCards(user, where, params, board);
  const now = new Date();
  const pinnedAt = new Map(columns.filter((c) => c.pinned).map((c, i) => [c.key, i]));
  const tintOf = (c: BoardColumnDef, i: number) => (c.completed ? DONE_TINT : c.key === BOARD_NONE ? NONE_TINT : TINTS[i % TINTS.length]);

  const body = (
    <>
      {leftOut.columns ? (
        <p role="note" className="mb-2 text-[0.8rem] text-sd-muted">
          The board shows the {BOARD_COLUMN_CAP} {VALUE_NOUN[by][1]} with the most requests. {leftOut.requests} more {leftOut.requests === 1 ? "request belongs" : "requests belong"} to {leftOut.columns} other{" "}
          {VALUE_NOUN[by][leftOut.columns === 1 ? 0 : 1]}: filter the list by {BOARD_BY[by].toLowerCase()} to see them.
        </p>
      ) : null}
      {columns.length ? (
        <div className="overflow-x-auto pb-2" role="group" aria-label={`Requests by ${BOARD_BY[by].toLowerCase()}`}>
          <div className="flex min-w-max gap-3">
            {columns.map((c, i) => (
              <section
                key={c.key}
                data-column={c.key}
                className={cx("w-[18.5rem] shrink-0 rounded-xl p-1.5", c.pinned && "sticky z-10 shadow-md")}
                style={{
                  backgroundColor: `color-mix(in oklab, ${tintOf(c, i)} 9%, var(--color-sd-canvas))`,
                  ...(c.pinned ? { left: `${(pinnedAt.get(c.key) ?? 0) * (COLUMN_REM + GAP_REM)}rem` } : {}),
                }}
                aria-label={`${c.label}: ${c.count} requests`}
              >
                <header className="flex items-center justify-between gap-2 px-2.5 py-2.5 text-[0.875rem] font-extrabold text-sd-title">
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: tintOf(c, i) }} />
                    <span className="truncate">{c.label}</span>
                    {c.pinned ? (
                      <span title="Pinned column" className="inline-flex shrink-0 text-sd-muted">
                        <Pin className="h-3.5 w-3.5" aria-hidden />
                        <span className="sr-only">Pinned</span>
                      </span>
                    ) : null}
                  </span>
                  <span className="rounded-full bg-white px-2 text-[0.75rem] font-bold tabular-nums text-sd-muted">{c.count}</span>
                </header>
                <ul className="space-y-2 pb-1">
                  {cards[i].map((r) => {
                    const overdue = isOverdueNow(r, now);
                    const ref = formatRef(r, settings);
                    return (
                      <li key={r.id} className="rounded-lg bg-white p-3 text-sm shadow-card" style={r.priority?.color ? { boxShadow: `inset 3px 0 0 ${r.priority.color}, var(--shadow-card)` } : undefined}>
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span>{ref}</span>
                          {r.priority ? <span title="Priority">{r.priority.name}</span> : null}
                        </div>
                        <Link href={`/requests/${r.number}`} className="mt-1 block font-bold leading-snug text-sd-title hover:text-indigo-700">
                          {r.subject}
                        </Link>
                        <div className="mt-1 text-xs text-slate-500">
                          {/* The column says the status only when the board is grouped by it. */}
                          {by === "status" ? "" : `${r.status.name} · `}
                          {r.technician?.name ?? "Unassigned"}
                          {r.resolutionDueAt ? ` · due ${formatDateTime(r.resolutionDueAt)}` : ""}
                          {overdue ? <span className="ml-1 rounded-full bg-red-50 px-2 py-0.5 font-bold text-red-700">Overdue</span> : null}
                        </div>
                        {targets ? (
                          <ActionForm action={moveBoardCardAction} hideSubmit className="mt-2">
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="by" value={by} />
                            <div className="flex gap-1">
                              {/* Not a controlled choice: it stays through the page's own refresh (LiveRequests) while the card stays in its column. */}
                              <select name="value" defaultValue="" aria-label={`Move ${ref} to`} className="min-w-0 flex-1 rounded-[0.5rem] border border-sd-border bg-white px-1.5 py-1 text-xs">
                                <option value="" disabled>
                                  Move to…
                                </option>
                                {boardMoveTargets(by, targets, c.key, r.groupId).map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                              {by === "status" ? (
                                <BoardMoveButton id={r.id} label={ref} fcr={r.reopenCount === 0 && r.technicianReassignCount === 0 && r.groupReassignCount === 0} className={moveButton} />
                              ) : (
                                <button className={moveButton}>Move</button>
                              )}
                            </div>
                          </ActionForm>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {c.count > BOARD_PER_COLUMN ? (
                  <Link href={listHref(columnFilter(by, c.key))} className="block px-2.5 py-2 text-xs font-bold text-indigo-700 hover:underline">
                    See all {c.count} in the list
                  </Link>
                ) : null}
              </section>
            ))}
          </div>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-sd-border p-6 text-center text-sm text-sd-muted">No requests in this view.</p>
      )}
    </>
  );
  return board.dialog ? <BoardStatusMoves config={board.dialog}>{body}</BoardStatusMoves> : body;
}
