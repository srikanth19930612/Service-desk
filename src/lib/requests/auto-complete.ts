// Closure rule "move the request on its own": when every task (and / or every checklist) of a
// request is finished, the request moves to Resolved or Closed. Called after a task or a
// checklist item changes. The move is made by the system, so the life cycle does not hold it
// back; the basic closure checks (such as a mandatory resolution) still do, and when they fail
// the request simply stays where it is.
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { parseItems } from "./checklists";
import { SYSTEM_ACTOR, updateRequest } from "./service";

export async function autoCompleteRequest(requestId: string) {
  const rule = (await getSetting("closureRules")).request;
  if (rule.autoComplete === "NONE") return false;
  const request = await db.request.findUnique({
    where: { id: requestId },
    select: { isDeleted: true, status: { select: { statusType: true } }, tasks: { select: { status: true } }, checklists: { select: { items: true } } },
  });
  if (!request || request.isDeleted || request.status.statusType === "COMPLETED") return false;
  const tasksDone = request.tasks.length > 0 && request.tasks.every((t) => t.status === "COMPLETED" || t.status === "CANCELED");
  const listsDone = request.checklists.length > 0 && request.checklists.every((c) => parseItems(c.items).every((i) => i.done));
  const ready = rule.autoCompleteWhen === "TASKS" ? tasksDone : rule.autoCompleteWhen === "CHECKLISTS" ? listsDone : tasksDone && listsDone;
  if (!ready) return false;
  const target = await db.status.findUnique({ where: { systemKey: rule.autoComplete === "CLOSED" ? "closed" : "resolved" } });
  if (!target) return false;
  const why = rule.autoCompleteWhen === "TASKS" ? "Every task is finished" : rule.autoCompleteWhen === "CHECKLISTS" ? "Every checklist is complete" : "Every task and checklist is finished";
  try {
    await updateRequest(requestId, { statusId: target.id }, SYSTEM_ACTOR, { reason: why, freeMove: true });
    return true;
  } catch {
    // A closure check (for example a missing resolution) keeps the request open.
    return false;
  }
}
