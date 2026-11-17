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
