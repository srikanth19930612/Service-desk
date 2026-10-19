// Fixed stage keys for changes, and the role fields a change carries. No database access.
import { CircleCheck, ClipboardList, FlaskConical, GraduationCap, Rocket, SearchCheck, Users, Wrench, type LucideIcon } from "lucide-react";

export const CHANGE_STAGES = [
  { key: "submission", label: "Submission" },
  { key: "planning", label: "Planning" },
  { key: "cab", label: "CAB evaluation" },
  { key: "implementation", label: "Implementation" },
  { key: "uat", label: "UAT" },
  { key: "release", label: "Release" },
  { key: "review", label: "Review" },
  { key: "close", label: "Close" },
] as const;
export type ChangeStageKey = (typeof CHANGE_STAGES)[number]["key"];
export const CHANGE_STAGE_LABEL = Object.fromEntries(CHANGE_STAGES.map((s) => [s.key, s.label])) as Record<string, string>;
export const isChangeStage = (s: string): s is ChangeStageKey => CHANGE_STAGES.some((x) => x.key === s);

/** Each stage's icon, as the reference shows it beside the stage name. */
export const CHANGE_STAGE_ICON: Record<ChangeStageKey, LucideIcon> = {
  submission: GraduationCap,
  planning: ClipboardList,
  cab: Users,
  implementation: Wrench,
  uat: FlaskConical,
  release: Rocket,
  review: SearchCheck,
  close: CircleCheck,
};

/** Role fields on a change, in display order. `cab` means the members of the change's CAB. */
export const CHANGE_ROLES = [
  { key: "requester", field: "requesterId", label: "Requester" },
  { key: "owner", field: "ownerId", label: "Change owner" },
  { key: "manager", field: "managerId", label: "Change manager" },
  { key: "implementer", field: "implementerId", label: "Implementer" },
  { key: "reviewer", field: "reviewerId", label: "Reviewer" },
  { key: "lineManager", field: "lineManagerId", label: "Line manager" },
  { key: "uatOwner", field: "uatOwnerId", label: "UAT owner" },
  { key: "approver", field: "approverId", label: "Change approver" },
] as const;
export const NOTIFY_ROLE_OPTIONS = [...CHANGE_ROLES.map((r) => ({ value: r.key, label: r.label })), { value: "cab", label: "CAB members" }];

/** Checks a workflow's stage list: known stages, no repeats, submission first and close last. */
export function validateWorkflowStages(stages: string[]): string | null {
  if (stages.length < 2) return "A workflow needs at least submission and close.";
  if (stages[0] !== "submission") return "A workflow must start with submission.";
  if (stages[stages.length - 1] !== "close") return "A workflow must end with close.";
  if (new Set(stages).size !== stages.length) return "Each stage can appear only once.";
  const unknown = stages.find((s) => !isChangeStage(s));
  if (unknown) return `Unknown stage: ${unknown}.`;
  // Keep the canonical order so "next stage" is always forward in the life cycle.
  const order = stages.map((s) => CHANGE_STAGES.findIndex((x) => x.key === s));
  if (order.some((v, i) => i > 0 && v < order[i - 1])) return "Stages must keep their usual order.";
  return null;
}

export function nextStage(stages: string[], current: string) {
  const i = stages.indexOf(current);
  return i >= 0 && i < stages.length - 1 ? stages[i + 1] : null;
}

export function earlierStages(stages: string[], current: string) {
  const i = stages.indexOf(current);
  return i > 0 ? stages.slice(0, i) : [];
}
