// Phase 298: automation sets request fields from what was stored when it was set up: a business
// rule's "Set technician", a custom action's field update, an SLA escalation's "Reassign to", a
// category's default group and technician. A value switched off since (a technician who left, a
// group or status no longer used) was still set, so requests went to people no longer working them.
// Automation now sets only values still switched on; the others are left out, as notices already
// leave out people switched off.
import type { Prisma } from "@/generated/prisma/client";
import type { db } from "@/lib/db";
import type { SettableField } from "@/lib/requests/rules";

type Tx = Prisma.TransactionClient | typeof db;

type Row = { id: string };
type Reader = (tx: Tx, ids: string[]) => Promise<Row[]>;

const active = { isActive: true } as const;
const pick = { id: true } as const;

/** Per settable field, the values still switched on among `ids`. */
const READERS: Record<SettableField, Reader> = {
  groupId: (tx, ids) => tx.technicianGroup.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  technicianId: (tx, ids) => tx.user.findMany({ where: { id: { in: ids }, userType: "TECHNICIAN", ...active }, select: pick }),
  priorityId: (tx, ids) => tx.priority.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  statusId: (tx, ids) => tx.status.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  categoryId: (tx, ids) => tx.category.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  subCategoryId: (tx, ids) => tx.subCategory.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  itemId: (tx, ids) => tx.item.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  levelId: (tx, ids) => tx.level.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  impactId: (tx, ids) => tx.impact.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  urgencyId: (tx, ids) => tx.urgency.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  requestTypeId: (tx, ids) => tx.requestType.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
  siteId: (tx, ids) => tx.site.findMany({ where: { id: { in: ids }, ...active }, select: pick }),
};

/**
 * Of the values automation would set, those still switched on (a technician must be an active
 * technician). Clearing a field (null or "") is always kept. `skipped` names what was left out.
 */
export async function activeSettable<T extends Partial<Record<SettableField, string | null | undefined>>>(
  tx: Tx,
  values: T,
): Promise<{ set: T; skipped: SettableField[] }> {
  const set = { ...values };
  const skipped: SettableField[] = [];
  for (const field of Object.keys(values) as SettableField[]) {
    const value = values[field];
    const reader = READERS[field];
    if (!value || !reader) continue;
    if (!(await reader(tx, [value])).length) {
      delete set[field];
      skipped.push(field);
    }
  }
  return { set, skipped };
}

/** Whether a person may still be handed work: an active technician. */
export async function isActiveTechnician(tx: Tx, id: string | null | undefined) {
  if (!id) return false;
  return Boolean(await tx.user.findFirst({ where: { id, userType: "TECHNICIAN", isActive: true }, select: { id: true } }));
}

/** The active people among `ids` (approvers may be any active user), in the order given. */
export async function activeUserIds(tx: Tx, ids: readonly string[]) {
  if (!ids.length) return [];
  const on = new Set((await tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { id: true } })).map((u) => u.id));
  return ids.filter((id) => on.has(id));
}
