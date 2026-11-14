// Phase 183: the reference's task dependency rule: a task cannot be closed while a task it waits
// on is still open ("Due to task dependency, task status can not be Closed"). It holds for request,
// problem, change, release and project tasks, each checked by its own save when a person completes
// the task (as the task closure rules are); starting a task early stays allowed.
import type { Prisma, TaskStatus } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;
/** The link table a task's dependencies are kept in. */
export type LinkKind = "request" | "project" | "work";

/** A task it waits on no longer holds it back once completed or canceled. */
const FINISHED: TaskStatus[] = ["COMPLETED", "CANCELED"];

/** The titles of the tasks this one waits on that are not finished yet, in the order they were linked. */
export async function openPredecessors(tx: Tx, kind: LinkKind, taskId: string): Promise<string[]> {
  const args = { where: { taskId, dependsOn: { status: { notIn: FINISHED } } }, orderBy: { createdAt: "asc" as const }, select: { dependsOn: { select: { title: true } } } };
  const rows = kind === "request" ? await tx.requestTaskLink.findMany(args) : kind === "project" ? await tx.projectTaskLink.findMany(args) : await tx.workTaskLink.findMany(args);
  return rows.map((r) => r.dependsOn.title);
}

/**
 * Why the task cannot be closed: the open tasks it waits on, three named at most. Pure.
 * "This task waits on "Order racks", which is still open. Close it first, or remove it from the task's dependencies."
 */
export function dependencyMessage(titles: string[]) {
  const named = titles.slice(0, 3).map((t) => `"${t}"`);
  const list = titles.length > 3 ? `${named.join(", ")} and ${titles.length - 3} more` : named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}` : named[0];
  const one = titles.length === 1;
  return `This task waits on ${list}, which ${one ? "is" : "are"} still open. Close ${one ? "it" : "them"} first, or remove ${one ? "it" : "them"} from the task's dependencies.`;
}
