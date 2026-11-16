// Phase 197: a problem's Actions > Mark as known error (and Unmark known error), as the reference
// has it: the Solution tab's known error tick, from the menu, for someone who may edit the problem.
// The change goes in the problem's history like any field. Server only.
import { db } from "@/lib/db";
import { oneProblemWhere } from "@/lib/problems/scope";
import { updateProblem, type ProblemActor } from "@/lib/problems/service";
import type { ScopedUser } from "@/lib/requests/scope";

/** Marks (or unmarks) the problem; null when the person may not edit it, or it is in the trash. */
export async function setKnownError(user: ScopedUser, id: string, on: boolean, actor: ProblemActor) {
  const where = oneProblemWhere(user, "edit", id);
  const problem = where ? await db.problem.findFirst({ where: { AND: [where, { isDeleted: false }] }, select: { id: true, number: true } }) : null;
  if (!problem) return null;
  await updateProblem(problem.id, { knownError: on }, actor);
  return problem;
}
