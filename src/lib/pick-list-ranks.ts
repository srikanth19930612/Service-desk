// The order of a pick list in Setup, for the change and release lists' sorts that put a record's
// priority, impact, urgency or risk in that order (Phases 208 and 209). Server only.
import { db } from "@/lib/db";

export type RankedPickList = "priority" | "impact" | "urgency" | "changeRisk";

/** A pick list's entries in their Setup order (then by name), as positions. */
export async function pickListRanks(model: RankedPickList): Promise<Map<string, number>> {
  const order = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
  const select = { id: true } as const;
  const rows =
    model === "priority"
      ? await db.priority.findMany({ orderBy: order, select })
      : model === "impact"
        ? await db.impact.findMany({ orderBy: order, select })
        : model === "urgency"
          ? await db.urgency.findMany({ orderBy: order, select })
          : await db.changeRisk.findMany({ orderBy: order, select });
  return new Map(rows.map((r, i) => [r.id, i]));
}
