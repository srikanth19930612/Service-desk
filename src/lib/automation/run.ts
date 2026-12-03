// Runs custom actions on a request. Called after the triggering change is committed, so
// every step uses the normal services and the request's history shows what ran.
import { db } from "@/lib/db";
import { addChecklistFromTemplate } from "@/lib/requests/checklists";
import { recordHistory } from "@/lib/requests/history";
import { NOTIFY_INCLUDE, notifyRequest } from "@/lib/requests/notify";
import { RequestError, resolveTargets, updateRequest, type Actor } from "@/lib/requests/service";
import { saveTask, submitForApproval } from "@/lib/requests/service-extras";
import { SETTABLE_FIELDS, type SettableField } from "@/lib/requests/rules";
import { activeSettable, activeUserIds, isActiveTechnician } from "./active-values";
import { getSetting } from "@/lib/settings";
import { parseAction, type ActionConfig } from "./actions";
import { startTimer } from "./timers";
import { queueWebhook } from "./webhooks";

/** Actions started by actions started by actions... stop here. */
const MAX_DEPTH = 3;

export type RunResult = { ran: string[]; failed: { name: string; error: string }[] };

/**
 * Runs the given custom actions, in order, on one request. `source` names what started
 * them (a trigger, a timer, a menu item) for the request's history. Never throws: a failing
 * action is recorded and the rest still run.
 */
export async function runCustomActions(actionIds: string[], requestId: string, actor: Actor, source: string, depth = 0): Promise<RunResult> {
  const result: RunResult = { ran: [], failed: [] };
  if (!actionIds.length || depth > MAX_DEPTH) return result;
  const rows = await db.customAction.findMany({ where: { id: { in: actionIds }, isActive: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const id of actionIds) {
    const row = byId.get(id);
    if (!row) continue;
    const action = parseAction(row);
    if (!action) {
      result.failed.push({ name: row.name, error: "The action's settings are incomplete." });
      continue;
    }
    try {
      await runOne(action, { id: row.id, name: row.name }, requestId, actor, depth);
      result.ran.push(row.name);
    } catch (err) {
      result.failed.push({ name: row.name, error: err instanceof Error ? err.message : String(err) });
    }
  }
  if (result.ran.length || result.failed.length) {
    await recordHistory(db, requestId, actor, "automation.ran", { source, ran: result.ran, failed: result.failed.map((f) => `${f.name}: ${f.error}`) });
  }
  return result;
}

async function runOne(action: ActionConfig, row: { id: string; name: string }, requestId: string, actor: Actor, depth: number) {
  const automation: Actor = { id: actor.id, name: `${actor.name} (via ${row.name})`, type: actor.type };
  switch (action.kind) {
    case "NOTIFICATION": {
      const request = await db.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
      const to = await resolveTargets(db, request, action.config.to);
      await notifyRequest(db, "custom_action", request, to, await getSetting("requests"), { "actor.name": actor.name }, { overrideSubject: action.config.subject, overrideBody: action.config.body });
      return;
    }
    case "FIELD_UPDATE": {
      const current = await db.request.findUniqueOrThrow({ where: { id: requestId } });
      const wanted: Partial<Record<SettableField, string>> = {};
      for (const { field, value } of action.config.set) {
        if (!action.config.override && current[field]) continue;
        wanted[field] = value;
      }
      // Phase 298: only values still switched on are set (a technician: an active technician).
      const { set: patch, skipped } = await activeSettable(db, wanted);
      if (Object.keys(patch).length) await updateRequest(requestId, patch, automation, { reason: `Custom action "${row.name}"`, freeMove: true, noTriggers: true });
      if (skipped.length && !Object.keys(patch).length) throw new RequestError(`Nothing set: ${skipped.map((f) => SETTABLE_FIELDS[f]).join(", ")} switched off since.`);
      return;
    }
    case "TASK": {
      const t = await db.taskTemplate.findUnique({ where: { id: action.config.templateId } });
      if (!t?.isActive) throw new RequestError("The task template is no longer available.");
      const hours = action.config.dueInHours ?? t.dueInHours;
      await saveTask(
        requestId,
        null,
        {
          title: action.config.title || t.title,
          description: t.description,
          // Phase 298: a group or owner switched off since is left out (the task stays unassigned).
          groupId: (await activeSettable(db, { groupId: action.config.groupId ?? t.groupId })).set.groupId ?? null,
          taskTypeId: t.taskTypeId,
      priorityId: t.priorityId,
      estimatedMinutes: t.estimatedMinutes,
      additionalCost: t.additionalCost,
      notifyBeforeMinutes: t.notifyBeforeMinutes,
          ownerId: (await isActiveTechnician(db, action.config.ownerId)) ? action.config.ownerId! : null,
          dueAt: hours ? new Date(Date.now() + hours * 3_600_000) : null,
          templateId: t.id,
        },
        automation,
      );
      return;
    }
    case "CHECKLIST":
      await addChecklistFromTemplate(requestId, action.config.templateId, automation);
      return;
    case "APPROVAL": {
      // Phase 298: approvers switched off since are left out; with none left, nothing is sent (an
      // approval nobody active can decide would hold the request for ever).
      const approvers = await activeUserIds(db, action.config.approverIds);
      if (!approvers.length) throw new RequestError("None of the approvers is active.");
      await submitForApproval(requestId, [approvers], automation, { anyone: action.config.rule === "anyone" });
      return;
    }
    case "WEBHOOK":
      await queueWebhook(row, action.config, requestId);
      return;
    case "TIMER":
      await startTimer(row, action.config, requestId, depth);
      return;
  }
}
