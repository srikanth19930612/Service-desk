// Phase 280: the priority matrix (Setup > Priority matrix). Its page draws a cell for each active
// impact and active urgency, offering the active priorities, and its save deleted every cell and
// wrote back the cells posted. So the cells of an impact or urgency switched off were lost on the
// next save (they come back into use when it is switched on again), and a cell set to a priority
// since switched off showed as empty and was cleared. The save now changes only the cells the page
// posted, and the page keeps offering a cell's own priority when it is switched off.
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

/** A posted cell: its impact and urgency, and the priority chosen (null for none). */
export type PostedCell = { impactId: string; urgencyId: string; priorityId: string | null };

/** The cells a posted matrix form holds (`cell:<impact>:<urgency>` = priority, empty for none). Pure. */
export function postedCells(entries: Iterable<[string, FormDataEntryValue]>): PostedCell[] {
  const cells = new Map<string, PostedCell>();
  for (const [key, value] of entries) {
    const parts = key.split(":");
    if (parts.length !== 3 || parts[0] !== "cell" || !parts[1] || !parts[2] || typeof value !== "string") continue;
    cells.set(`${parts[1]}:${parts[2]}`, { impactId: parts[1], urgencyId: parts[2], priorityId: value.trim() || null });
  }
  return [...cells.values()];
}

/**
 * Saves the cells the page posted: a chosen priority is set, an empty choice clears the cell, and
 * cells the page did not post (an impact or urgency switched off) are left as they are. Cells naming
 * an impact, urgency or priority that no longer exists are skipped.
 */
export async function savePriorityCells(tx: Tx, cells: PostedCell[]): Promise<{ set: number; cleared: number }> {
  const ids = (list: (string | null)[]) => [...new Set(list.filter((x): x is string => Boolean(x)))];
  const [impacts, urgencies, priorities] = await Promise.all([
    tx.impact.findMany({ where: { id: { in: ids(cells.map((c) => c.impactId)) } }, select: { id: true } }),
    tx.urgency.findMany({ where: { id: { in: ids(cells.map((c) => c.urgencyId)) } }, select: { id: true } }),
    tx.priority.findMany({ where: { id: { in: ids(cells.map((c) => c.priorityId)) } }, select: { id: true } }),
  ]);
  const known = (list: { id: string }[]) => new Set(list.map((x) => x.id));
  const [impact, urgency, priority] = [known(impacts), known(urgencies), known(priorities)];
  let set = 0;
  let cleared = 0;
  for (const c of cells) {
    if (!impact.has(c.impactId) || !urgency.has(c.urgencyId)) continue;
    const where = { impactId_urgencyId: { impactId: c.impactId, urgencyId: c.urgencyId } };
    if (c.priorityId === null) {
      cleared += (await tx.priorityMatrix.deleteMany({ where: { impactId: c.impactId, urgencyId: c.urgencyId } })).count;
    } else if (priority.has(c.priorityId)) {
      await tx.priorityMatrix.upsert({ where, update: { priorityId: c.priorityId }, create: { impactId: c.impactId, urgencyId: c.urgencyId, priorityId: c.priorityId } });
      set++;
    }
  }
  return { set, cleared };
}
