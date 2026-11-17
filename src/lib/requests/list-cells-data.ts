// Phase 229: the request list's text columns (list-cells.ts) for the requests a page shows. One query
// for the request's own values and the records it points to, and one per looked-up column shown.
// Server only.
import { db } from "@/lib/db";
import type { SortValue } from "@/lib/list-table";
import { formatMoney } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { CELL_COLUMNS, cellSelect, cellText, isLookedUpCell, type CellColumn, type CellSource } from "./list-cells";
import { formatRef } from "./ref";
import { lookedUpValues } from "./sort-ids";
import { taskProgress, workingOf, workingText } from "./worklog-timer";

/**
 * Phase 230: by request id, its tasks done of all (Tasks column) and who is working on it, worded
 * for the viewer (Worklog timer column), for the columns shown. Nothing when neither is shown.
 */
export async function requestListActivity(ids: string[], columns: readonly string[], viewerId: string) {
  const out = new Map<string, { progress?: ReturnType<typeof taskProgress>; working?: { count: number; text: string } | null }>();
  const tasks = columns.includes("tasks");
  const timers = columns.includes("worklogTimer");
  if (!ids.length || (!tasks && !timers)) return out;
  const [counts, running] = await Promise.all([
    tasks ? db.requestTask.groupBy({ by: ["requestId", "status"], where: { requestId: { in: ids } }, _count: { _all: true } }) : [],
    timers ? db.worklog.findMany({ where: { requestId: { in: ids }, endedAt: null }, select: { requestId: true, technicianId: true } }) : [],
  ]);
  for (const id of ids) {
    const entry: { progress?: ReturnType<typeof taskProgress>; working?: { count: number; text: string } | null } = {};
    if (tasks) {
      const mine = counts.filter((c) => c.requestId === id);
      entry.progress = taskProgress(
        mine.filter((c) => c.status === "COMPLETED").reduce((s, c) => s + c._count._all, 0),
        mine.reduce((s, c) => s + c._count._all, 0),
      );
    }
    if (timers) {
      const w = workingOf(
        running.filter((r) => r.requestId === id).map((r) => r.technicianId),
        viewerId,
      );
      entry.working = w.count ? { count: w.count, text: workingText(w.mine, w.others) } : null;
    }
    out.set(id, entry);
  }
  return out;
}

/** By request id, the text of each text column shown (null: none). Nothing when none is shown. */
export async function requestListCells(ids: string[], columns: readonly string[]): Promise<Map<string, Partial<Record<CellColumn, string | null>>>> {
  const shown = CELL_COLUMNS.filter((k) => columns.includes(k));
  if (!shown.length || !ids.length) return new Map();
  const [rows, looked, requests, operations] = await Promise.all([
    db.request.findMany({ where: { id: { in: ids } }, select: cellSelect(shown) }) as unknown as Promise<CellSource[]>,
    Promise.all(shown.filter(isLookedUpCell).map(async (k) => [k, await lookedUpValues(k, ids)] as const)).then((pairs) => new Map<CellColumn, Map<string, SortValue>>(pairs)),
    getSetting("requests"),
    getSetting("operations"),
  ]);
  const format = {
    ref: (r: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" }) => formatRef(r, requests),
    projectRef: (n: number) => `${operations.projectPrefix}${n}`,
    money: (amount: number) => formatMoney(amount, operations.currency),
  };
  return new Map(rows.map((r) => [r.id, Object.fromEntries(shown.map((k) => [k, cellText(k, r, looked.get(k)?.get(r.id), format)]))]));
}
