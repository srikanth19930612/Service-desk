// Request life cycles: which status moves a request may make, who may make them and what
// must be filled in first. A life cycle is attached to request templates; requests from a
// template without one move freely. System actions (automation, email, auto-close) are not
// held back by it.
import type { Prisma } from "@/generated/prisma/client";

/** Request fields a move can require, with the label shown in the error. */
export const LIFE_CYCLE_FIELDS = {
  technicianId: "Technician",
  groupId: "Group",
  categoryId: "Category",
  subCategoryId: "Sub category",
  priorityId: "Priority",
  resolution: "Resolution",
  closureCodeId: "Closure code",
  dueAt: "Due by",
} as const;
export type LifeCycleField = keyof typeof LIFE_CYCLE_FIELDS;
export const isLifeCycleField = (v: string): v is LifeCycleField => v in LIFE_CYCLE_FIELDS;

export type Transition = { fromStatusId: string; toStatusId: string; requiredFields: string[]; groupIds: string[]; onlyAssignee: boolean };
export type Mover = { userId: string | null; groupIds: string[] };

/** True when the status takes part in the cycle; statuses outside it move freely. */
const inCycle = (transitions: Transition[], statusId: string) => transitions.some((t) => t.fromStatusId === statusId || t.toStatusId === statusId);

/** Whether this person may make this move (ignoring required fields). */
function mayMove(t: Transition, who: Mover, technicianId: string | null) {
  if (t.onlyAssignee && (!who.userId || who.userId !== technicianId)) return false;
  if (t.groupIds.length && !t.groupIds.some((g) => who.groupIds.includes(g))) return false;
  return true;
}

/**
 * The statuses this person may move the request to from `from` (the current status is
 * always included). `null` means every status is open (no cycle, or the current status is
 * outside it).
 */
export function allowedTargets(transitions: Transition[], from: string, who: Mover, technicianId: string | null): string[] | null {
  if (!transitions.length || !inCycle(transitions, from)) return null;
  return [from, ...transitions.filter((t) => t.fromStatusId === from && mayMove(t, who, technicianId)).map((t) => t.toStatusId)];
}

export type MoveCheck = { ok: true } | { ok: false; message: string; errors: Record<string, string[]> };

/** Checks one move against the cycle, using the request as it will be after the edit. */
export function checkMove(transitions: Transition[], from: string, to: string, who: Mover, next: Record<string, unknown>, fieldLabels: Record<string, string> = LIFE_CYCLE_FIELDS): MoveCheck {
  if (from === to || !transitions.length || !inCycle(transitions, from)) return { ok: true };
  const t = transitions.find((x) => x.fromStatusId === from && x.toStatusId === to);
  if (!t) return { ok: false, message: "The life cycle does not allow this status change.", errors: { statusId: ["Not an allowed next status."] } };
  if (!mayMove(t, who, (next.technicianId as string | null) ?? null)) {
    const why = t.onlyAssignee ? "Only the assigned technician may make this change." : "Only members of the allowed groups may make this change.";
    return { ok: false, message: why, errors: { statusId: [why] } };
  }
  const errors: Record<string, string[]> = {};
  for (const f of t.requiredFields) {
    if (!(f in fieldLabels)) continue;
    const v = next[f];
    if (v === null || v === undefined || (typeof v === "string" && !v.trim())) errors[f] = [`Fill in ${fieldLabels[f].toLowerCase()} to make this change.`];
  }
  if (Object.keys(errors).length) return { ok: false, message: "Fill in the fields this status change needs.", errors };
  return { ok: true };
}

type Tx = Prisma.TransactionClient;

/** The active cycle's moves for a template (empty when it has none). */
export async function transitionsForTemplate(tx: Tx, templateId: string | null | undefined): Promise<Transition[]> {
  if (!templateId) return [];
  const tpl = await tx.requestTemplate.findUnique({
    where: { id: templateId },
    select: { lifeCycle: { select: { isActive: true, transitions: { select: { fromStatusId: true, toStatusId: true, requiredFields: true, groupIds: true, onlyAssignee: true } } } } },
  });
  return tpl?.lifeCycle?.isActive ? tpl.lifeCycle.transitions : [];
}

/** The technician groups a person belongs to. */
export async function moverOf(tx: Tx, userId: string | null): Promise<Mover> {
  if (!userId) return { userId: null, groupIds: [] };
  const rows = await tx.technicianGroupMember.findMany({ where: { userId }, select: { groupId: true } });
  return { userId, groupIds: rows.map((r) => r.groupId) };
}

/** Narrows a list of status choices to the moves this person may make on the request. */
export async function limitStatusChoices<T extends { value: string }>(
  tx: Tx,
  choices: T[],
  request: { statusId: string; templateId: string | null; technicianId: string | null },
  userId: string,
): Promise<T[]> {
  const transitions = await transitionsForTemplate(tx, request.templateId);
  const allowed = allowedTargets(transitions, request.statusId, await moverOf(tx, userId), request.technicianId);
  return allowed ? choices.filter((c) => allowed.includes(c.value)) : choices;
}
