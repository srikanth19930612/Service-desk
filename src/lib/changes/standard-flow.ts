// Phase 404: the Standard change request workflow, added from Setup > Change workflows (an upgrade
// does not run the seed, so it is not seeded). Its statuses carry the wording of the workflow as it
// was drawn, kept for the workflows that list them; where a stage already has a status of the
// same name, that one is used. Adding it twice changes nothing: a workflow of this name stays as
// it is, with whatever was adjusted on it since.
import { db } from "@/lib/db";
import { flowProblem, FLOW_ROLE_KEYS, type ChangeFlow, type FlowTarget } from "./flow";
import type { ChangeStageKey } from "./stages";

export const STANDARD_FLOW_NAME = "Standard change request";
export const STANDARD_FLOW_STAGES = ["submission", "planning", "cab", "implementation", "review", "close"];

type Spec = {
  key: string;
  stage: ChangeStageKey;
  /** A built-in status, by its system key (it keeps the name the desk gave it). */
  builtIn?: string;
  name?: string;
  description?: string;
  color?: string;
  notifyRoles?: string[];
  /** The point where the engine sets this status instead of the built-in one. */
  entry?: string;
  /** Set by the engine only (the CAB vote). */
  isSystem?: boolean;
};

const BLUE = "#2563eb";
const GREEN = "#16a34a";
const RED = "#dc2626";
const AMBER = "#d97706";
const VIOLET = "#7c3aed";

// No status here mails the requester: the desk stays quiet to customers unless Setup says otherwise.
const STATUSES: Spec[] = [
  { key: "requested", stage: "submission", builtIn: "submission.default" },
  { key: "planning", stage: "planning", name: "Planning In Progress", description: "The plan, schedule and backout are being written", color: VIOLET, notifyRoles: ["owner"], entry: "planning.default" },
  { key: "planApproved", stage: "planning", name: "Approved", description: "The plan is approved", color: GREEN, notifyRoles: ["owner"] },
  { key: "planRejected", stage: "planning", name: "Rejected", description: "The plan was turned down", color: RED, notifyRoles: ["owner"] },
  { key: "submitted", stage: "planning", name: "Submitted for Review", description: "Complete, and with the line manager for approval", color: BLUE, notifyRoles: [] },
  { key: "info", stage: "planning", name: "Requested for Information", description: "More detail is needed before it can go on", color: AMBER, notifyRoles: ["owner"] },
  { key: "cabPending", stage: "cab", name: "Approval Pending", description: "The CAB is deciding", color: AMBER, notifyRoles: ["cab", "owner", "manager"], entry: "cab.pending", isSystem: true },
  { key: "cabApproved", stage: "cab", name: "Approved", description: "The CAB approved the change", color: GREEN, notifyRoles: ["owner", "manager"], entry: "cab.approved", isSystem: true },
  { key: "cabRejected", stage: "cab", name: "Rejected", description: "The CAB rejected the change: send it back or cancel it", color: RED, notifyRoles: ["owner", "manager"], entry: "cab.rejected", isSystem: true },
  { key: "implementing", stage: "implementation", name: "In Progress", description: "The work is under way", color: VIOLET, notifyRoles: ["implementer"], entry: "implementation.default" },
  { key: "onHold", stage: "implementation", name: "On Hold", description: "Stopped for now", color: AMBER, notifyRoles: ["owner", "manager"] },
  { key: "implemented", stage: "implementation", name: "Completed", description: "The work is finished: on to the review", color: GREEN, notifyRoles: [] },
  { key: "backOut", stage: "implementation", name: "Back Out", description: "The backout plan was used: the review records the failure", color: RED, notifyRoles: ["owner", "manager"] },
  { key: "reviewing", stage: "review", name: "In Progress", description: "Looking back at how it went", color: VIOLET, notifyRoles: ["reviewer"], entry: "review.default" },
  { key: "reviewed", stage: "review", name: "Completed", description: "Reviewed: the change is completed", color: GREEN, notifyRoles: [] },
  { key: "reviewFailed", stage: "review", name: "Failed", description: "The change did not work: it is cancelled once someone confirms", color: RED, notifyRoles: ["owner", "manager"] },
  { key: "closing", stage: "close", name: "In Progress", description: "Final checks before closing", color: BLUE, notifyRoles: ["manager"], entry: "close.default" },
  { key: "completed", stage: "close", builtIn: "close.completed" },
  { key: "cancelled", stage: "close", builtIn: "close.cancelled" },
];

/** The fields the workflow asks for before "Submitted for Review" (changed under the workflow in Setup). */
export const STANDARD_FLOW_CONDITION_FIELDS = ["description", "rolloutPlan", "backoutPlan", "scheduledStart", "scheduledEnd", "lineManagerId", "cabId"];

/** The workflow's flow over the ids its statuses got. */
function standardFlow(id: Record<string, string>): ChangeFlow {
  const at = (key: string): FlowTarget => ({ stage: STATUSES.find((s) => s.key === key)!.stage, statusId: id[key] });
  return {
    statusIds: STATUSES.map((s) => id[s.key]),
    entry: Object.fromEntries(STATUSES.filter((s) => s.entry).map((s) => [s.entry!, id[s.key]])),
    conditions: [{ statusId: id.submitted, name: "Is the change request complete? Is there a backout plan?", fields: STANDARD_FLOW_CONDITION_FIELDS }],
    steps: [
      { id: "requested", kind: "move", from: id.requested, to: at("planning"), trigger: "auto" },
      { id: "line-manager", kind: "approval", from: id.submitted, name: "Line Manager Approval", roles: ["lineManager"], rule: "ANYONE", approved: at("cabPending"), rejected: at("cancelled") },
      { id: "cab-approved", kind: "move", from: id.cabApproved, to: at("implementing"), trigger: "auto" },
      { id: "implemented", kind: "move", from: id.implemented, to: at("reviewing"), trigger: "auto" },
      { id: "back-out", kind: "move", from: id.backOut, to: at("reviewFailed"), trigger: "auto" },
      { id: "reviewed", kind: "move", from: id.reviewed, to: at("completed"), trigger: "auto" },
      // A failed review ends in Cancelled, but only once someone confirms: cancelling cannot be undone.
      { id: "review-failed", kind: "move", from: id.reviewFailed, to: at("cancelled"), trigger: "manual" },
    ],
  };
}

/** A reason the workflow cannot be added, as Setup shows it. */
export class StandardFlowError extends Error {}

export type StandardFlowResult =
  | { state: "exists"; workflowId: string }
  | { state: "added"; workflowId: string; createdStatusIds: string[]; changeType: string | null };

/**
 * Adds the workflow with its statuses, and makes it the workflow of one change type when asked.
 * `name` is for tests, which add it under a name of their own.
 */
export async function installStandardChangeFlow(options: { changeTypeId?: string | null; name?: string } = {}): Promise<StandardFlowResult> {
  const name = options.name ?? STANDARD_FLOW_NAME;
  return db.$transaction(async (tx) => {
    const existing = await tx.changeWorkflow.findUnique({ where: { name }, select: { id: true } });
    if (existing) return { state: "exists", workflowId: existing.id };
    const id: Record<string, string> = {};
    const createdStatusIds: string[] = [];
    for (const s of STATUSES) {
      const found = s.builtIn
        ? await tx.stageStatus.findUnique({ where: { module_systemKey: { module: "CHANGE", systemKey: s.builtIn } } })
        : await tx.stageStatus.findUnique({ where: { module_stage_name: { module: "CHANGE", stage: s.stage, name: s.name! } } });
      if (s.builtIn && !found) throw new StandardFlowError(`The built-in "${s.builtIn}" status is missing. Restore it before adding the workflow.`);
      if (found) {
        id[s.key] = found.id;
        continue;
      }
      const max = await tx.stageStatus.aggregate({ where: { module: "CHANGE", stage: s.stage }, _max: { sortOrder: true } });
      const made = await tx.stageStatus.create({
        data: { module: "CHANGE", stage: s.stage, name: s.name!, description: s.description, color: s.color, notifyRoles: s.notifyRoles ?? [], isSystem: s.isSystem ?? false, listedOnly: true, sortOrder: (max._max.sortOrder ?? 0) + 1 },
      });
      id[s.key] = made.id;
      createdStatusIds.push(made.id);
    }
    const flow = standardFlow(id);
    const statuses = await tx.stageStatus.findMany({ where: { module: "CHANGE" }, select: { id: true, stage: true, systemKey: true } });
    const problem = flowProblem(flow, STANDARD_FLOW_STAGES, statuses, FLOW_ROLE_KEYS);
    if (problem) throw new StandardFlowError(`The workflow could not be added. ${problem}`);
    const workflow = await tx.changeWorkflow.create({
      data: {
        name,
        description: "Planning with a line manager approval, CAB approval, implementation (completed or backed out), review and close",
        kind: "STANDARD",
        stages: STANDARD_FLOW_STAGES,
        flow,
      },
    });
    let changeType: string | null = null;
    if (options.changeTypeId) {
      const type = await tx.changeType.findUnique({ where: { id: options.changeTypeId }, select: { id: true, name: true } });
      if (!type) throw new StandardFlowError("That change type no longer exists.");
      await tx.changeType.update({ where: { id: type.id }, data: { workflowId: workflow.id } });
      changeType = type.name;
    }
    return { state: "added", workflowId: workflow.id, createdStatusIds, changeType };
  });
}
