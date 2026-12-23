// Phase 404: what a change workflow can hold beyond its order of stages. No database access.
//
// - `statusIds`: the statuses the workflow offers (none listed: every status not kept for listing
//   workflows). A workflow drawn with its own wording lists its own statuses.
// - `entry`: the status a change gets where the engine sets one ("planning.default",
//   "cab.pending", "cab.approved", "cab.rejected"...), instead of the built-in one.
// - `conditions`: fields a change must have before it may take a status.
// - `steps`: what happens when a change has a status. A move sends it to a stage and status, by
//   itself or when someone confirms; an approval asks the holders of change roles and sends it
//   one way when approved and another when rejected. A status has at most one step.
import * as z from "zod";
import { CHANGE_ROLES, CHANGE_STAGE_LABEL, isChangeStage } from "./stages";

const id = z.string().min(1).max(60);
const target = z.object({ stage: z.string().refine(isChangeStage), statusId: id });
export type FlowTarget = z.infer<typeof target>;

const moveStep = z.object({ id, kind: z.literal("move"), from: id, to: target, trigger: z.enum(["auto", "manual"]) });
const approvalStep = z.object({
  id,
  kind: z.literal("approval"),
  from: id,
  name: z.string().trim().min(1).max(100),
  roles: z.array(z.string().min(1).max(60)).min(1).max(10),
  rule: z.enum(["ANYONE", "EVERYONE", "FIRST_RESPONSE"]),
  approved: target,
  rejected: target,
});
const FlowSchema = z.object({
  statusIds: z.array(id).max(200).default([]),
  entry: z.record(z.string().max(40), id).default({}),
  conditions: z.array(z.object({ statusId: id, name: z.string().trim().min(1).max(200), fields: z.array(z.string().min(1).max(60)).max(40) })).max(50).default([]),
  steps: z.array(z.discriminatedUnion("kind", [moveStep, approvalStep])).max(100).default([]),
});
export type ChangeFlow = z.infer<typeof FlowSchema>;
export type FlowStep = ChangeFlow["steps"][number];
export type FlowMove = Extract<FlowStep, { kind: "move" }>;
export type FlowApproval = Extract<FlowStep, { kind: "approval" }>;
export type FlowCondition = ChangeFlow["conditions"][number];

/** The stored flow, or null when the workflow has none or it cannot be read (then the plain stage order applies). */
export function parseFlow(stored: unknown): ChangeFlow | null {
  if (stored === null || stored === undefined) return null;
  const r = FlowSchema.safeParse(stored);
  return r.success ? r.data : null;
}

/** A workflow column holds something that is not a flow. */
export const flowUnreadable = (stored: unknown) => stored !== null && stored !== undefined && !FlowSchema.safeParse(stored).success;

export const stepFrom = (flow: ChangeFlow | null, statusId: string) => flow?.steps.find((s) => s.from === statusId) ?? null;
export const conditionFor = (flow: ChangeFlow | null, statusId: string) => flow?.conditions.find((c) => c.statusId === statusId) ?? null;

type StatusLike = { id: string; stage: string; listedOnly: boolean };

/** Whether the workflow offers a status: one it lists, or, when it lists none, one not kept for listing workflows. */
export function flowOffers(flow: ChangeFlow | null, status: { id: string; listedOnly: boolean }) {
  return flow?.statusIds.length ? flow.statusIds.includes(status.id) : !status.listedOnly;
}

/** The stage's statuses the workflow offers. */
export const offeredStatuses = <T extends StatusLike>(flow: ChangeFlow | null, statuses: T[], stage: string) => statuses.filter((s) => s.stage === stage && flowOffers(flow, s));

/** Whether changes leave a stage through its statuses' steps, so the plain "next stage" move is not offered there. */
export function stageHasSteps(flow: ChangeFlow | null, statuses: { id: string; stage: string }[], stage: string) {
  if (!flow?.steps.length) return false;
  const inStage = new Set(statuses.filter((s) => s.stage === stage).map((s) => s.id));
  return flow.steps.some((s) => inStage.has(s.from));
}

/**
 * The fields a condition can ask for, with how they read. All are columns of the change. `plan`
 * marks the four filled in on the change's Planning tab (PLAN_SECTIONS); the rest are on Edit
 * (its people and Group fields are shown there to those who may assign changes).
 */
export const FLOW_FIELDS: { key: string; label: string; plan?: true }[] = [
  { key: "description", label: "Description" },
  { key: "changeTypeId", label: "Change type" },
  { key: "categoryId", label: "Category" },
  { key: "priorityId", label: "Priority" },
  { key: "impactId", label: "Impact" },
  { key: "urgencyId", label: "Urgency" },
  { key: "riskId", label: "Change risk" },
  { key: "reasonId", label: "Reason for change" },
  { key: "servicesAffected", label: "Services affected" },
  { key: "impactDetails", label: "Impact details", plan: true },
  { key: "rolloutPlan", label: "Rollout plan", plan: true },
  { key: "backoutPlan", label: "Backout plan", plan: true },
  { key: "checklist", label: "Checklist", plan: true },
  { key: "scheduledStart", label: "Scheduled start" },
  { key: "scheduledEnd", label: "Scheduled end" },
  { key: "downtimeTypeId", label: "Downtime type" },
  { key: "groupId", label: "Group" },
  { key: "cabId", label: "CAB" },
  ...CHANGE_ROLES.filter((r) => r.key !== "requester").map((r) => ({ key: r.field as string, label: r.label as string })),
];

const filled = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";

const missing = (record: Record<string, unknown>, fields: string[]) => FLOW_FIELDS.filter((f) => fields.includes(f.key) && !filled(record[f.key]));

/** The labels of a condition's fields the change does not have yet. */
export function missingFields(record: Record<string, unknown>, fields: string[]) {
  return missing(record, fields).map((f) => f.label);
}

/**
 * The same, said with where each is filled in, so the person is not sent to Edit for a plan:
 * "Description, CAB (Edit) and Backout plan (Planning tab)". Null when nothing is missing.
 */
export function missingFieldsByPlace(record: Record<string, unknown>, fields: string[]): string | null {
  const all = missing(record, fields);
  const said = (plan: boolean, place: string) => {
    const labels = all.filter((f) => Boolean(f.plan) === plan).map((f) => f.label);
    return labels.length ? `${labels.join(", ")} (${place})` : null;
  };
  return [said(false, "Edit"), said(true, "Planning tab")].filter(Boolean).join(" and ") || null;
}

/** The change roles an approval step can ask (the role fields of a change; custom roles by their keys). */
export const FLOW_ROLE_KEYS: string[] = CHANGE_ROLES.filter((r) => r.key !== "requester").map((r) => r.key);

type Named = { id: string; stage: string; name: string };

/** "Review: In Progress", as steps are written out. */
export function targetLabel(t: FlowTarget, statuses: Named[]) {
  return `${CHANGE_STAGE_LABEL[t.stage] ?? t.stage}: ${statuses.find((s) => s.id === t.statusId)?.name ?? "a removed status"}`;
}

/** One line per step and condition, in the workflow's stage order, for Setup and the workflow view. */
export function describeFlow(flow: ChangeFlow, stages: string[], statuses: Named[], roleLabels: Record<string, string>) {
  const name = (statusId: string) => {
    const s = statuses.find((x) => x.id === statusId);
    return s ? `${CHANGE_STAGE_LABEL[s.stage] ?? s.stage}: ${s.name}` : "a removed status";
  };
  const order = (statusId: string) => {
    const s = statuses.find((x) => x.id === statusId);
    return s ? stages.indexOf(s.stage) * 1000 + statuses.indexOf(s) : 1e9;
  };
  const lines: { key: string; at: number; when: string; then: string }[] = [];
  for (const c of flow.conditions) {
    const labels = FLOW_FIELDS.filter((f) => c.fields.includes(f.key)).map((f) => f.label);
    lines.push({ key: `c:${c.statusId}`, at: order(c.statusId) - 0.5, when: `Before ${name(c.statusId)}`, then: `${c.name} Needs: ${labels.join(", ") || "nothing"}.` });
  }
  for (const s of flow.steps) {
    if (s.kind === "move") {
      lines.push({ key: s.id, at: order(s.from), when: name(s.from), then: `${s.trigger === "auto" ? "Moves by itself to" : "Waits for someone to move it to"} ${targetLabel(s.to, statuses)}.` });
    } else {
      const who = s.roles.map((r) => roleLabels[r] ?? r).join(", ");
      lines.push({ key: s.id, at: order(s.from), when: name(s.from), then: `${s.name}: asks ${who}. Approved: ${targetLabel(s.approved, statuses)}. Rejected: ${targetLabel(s.rejected, statuses)}.` });
    }
  }
  return lines.sort((a, b) => a.at - b.at);
}

/** What is wrong with a flow for a workflow's stages and the statuses that exist, or null. */
export function flowProblem(flow: ChangeFlow, stages: string[], statuses: { id: string; stage: string; systemKey?: string | null }[], roleKeys: string[]): string | null {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const inWorkflow = (statusId: string) => {
    const s = byId.get(statusId);
    return Boolean(s && stages.includes(s.stage));
  };
  if (flow.statusIds.some((x) => !inWorkflow(x))) return "A listed status no longer exists or belongs to a stage the workflow does not have.";
  const listed = (statusId: string) => !flow.statusIds.length || flow.statusIds.includes(statusId);
  // Completing and cancelling stay with the two built-in Close statuses the desk counts on.
  const entryKeys = stages.flatMap((s) => (s === "cab" ? ["cab.pending", "cab.approved", "cab.rejected"] : [`${s}.default`]));
  for (const [key, statusId] of Object.entries(flow.entry)) {
    if (!entryKeys.includes(key)) return `"${key}" is not a point where this workflow sets a status.`;
    if (byId.get(statusId)?.stage !== key.split(".")[0] || !listed(statusId)) return `The status for "${key}" is not a status the workflow offers in that stage.`;
  }
  // CAB evaluation always starts on its waiting status, and the vote moves it from there.
  const cabWaits = flow.entry["cab.pending"] ?? statuses.find((s) => s.systemKey === "cab.pending")?.id;
  const at = (stage: string) => stages.indexOf(stage);
  const seen = new Set<string>();
  for (const s of flow.steps) {
    if (!inWorkflow(s.from) || !listed(s.from)) return "A step starts from a status the workflow does not offer.";
    if (seen.has(s.from)) return "A status can have only one step.";
    seen.add(s.from);
    const from = byId.get(s.from)!.stage;
    if (from === "close") return "A step cannot start from a Close status.";
    if (s.from === cabWaits) return "A step cannot start from the status that waits for the CAB: its vote decides.";
    if (s.kind === "approval" && from === "cab") return "An approval step cannot start in CAB evaluation, which has its own vote.";
    for (const t of s.kind === "move" ? [s.to] : [s.approved, s.rejected]) {
      if (byId.get(t.statusId)?.stage !== t.stage || !stages.includes(t.stage) || !listed(t.statusId)) return "A step leads to a status the workflow does not offer in that stage.";
      if (t.statusId === s.from) return "A step cannot lead to its own status.";
      if (at(t.stage) < at(from)) return "A step cannot lead back to an earlier stage (Send back does that).";
      if (t.stage === "cab" && (from === "cab" || t.statusId !== cabWaits)) return "A step into CAB evaluation must come from an earlier stage and lead to the status that waits for the CAB.";
    }
    if (s.kind === "approval" && s.roles.some((r) => !roleKeys.includes(r))) return "An approval step asks a role that does not exist.";
  }
  if (flow.conditions.some((c) => !inWorkflow(c.statusId) || c.fields.some((f) => !FLOW_FIELDS.some((x) => x.key === f)))) return "A condition names a status or field that does not exist.";
  return null;
}
