// Problem life cycles: which status moves a problem may make, who may make them and what must
// be filled in first (Setup > Life cycles > Problem). A cycle is attached to problem templates
// and copied onto each problem made from one; "Revoke life cycle" detaches it from a problem.
// Moves made by the system are not held back.
import type { Prisma, ProblemStatus } from "@/generated/prisma/client";
import { allowedTargets, checkMove, moverOf, type Transition } from "@/lib/requests/life-cycle";

type Tx = Prisma.TransactionClient;

/** Problem fields a move can require. */
export const PROBLEM_LIFE_CYCLE_FIELDS: Record<string, string> = {
  technicianId: "Technician",
  groupId: "Group",
  categoryId: "Category",
  priorityId: "Priority",
  impactId: "Impact",
  urgencyId: "Urgency",
  symptoms: "Symptoms",
  impactDetails: "Impact details",
  rootCause: "Root cause",
  workaround: "Workaround",
  resolution: "Resolution",
  closureCodeId: "Closure code",
  dueAt: "Due by",
};

export type ProblemMove = Transition & { label: string | null };

/** The active cycle's moves (empty when the problem has none or it is switched off). */
export async function problemTransitions(tx: Tx, lifeCycleId: string | null | undefined): Promise<ProblemMove[]> {
  if (!lifeCycleId) return [];
  const lc = await tx.problemLifeCycle.findUnique({
    where: { id: lifeCycleId },
    select: { isActive: true, transitions: { orderBy: { sortOrder: "asc" }, select: { fromStatus: true, toStatus: true, requiredFields: true, groupIds: true, onlyAssignee: true, label: true } } },
  });
  if (!lc?.isActive) return [];
  return lc.transitions.map((t) => ({ fromStatusId: t.fromStatus, toStatusId: t.toStatus, requiredFields: t.requiredFields, groupIds: t.groupIds, onlyAssignee: t.onlyAssignee, label: t.label }));
}

/** Throws-ready check of one status change by a person. */
export async function checkProblemMove(tx: Tx, problem: { lifeCycleId: string | null; status: ProblemStatus }, to: ProblemStatus, actorId: string | null, next: Record<string, unknown>) {
  const moves = await problemTransitions(tx, problem.lifeCycleId);
  return checkMove(moves, problem.status, to, await moverOf(tx, actorId), next, PROBLEM_LIFE_CYCLE_FIELDS);
}

/** The buttons to show on a problem: moves this person may make from the current status. */
export async function problemMoveButtons(tx: Tx, problem: { lifeCycleId: string | null; status: ProblemStatus; technicianId: string | null }, userId: string) {
  const moves = await problemTransitions(tx, problem.lifeCycleId);
  const who = await moverOf(tx, userId);
  const allowed = allowedTargets(moves, problem.status, who, problem.technicianId);
  if (!allowed) return null;
  return moves.filter((m) => m.fromStatusId === problem.status && allowed.includes(m.toStatusId));
}
