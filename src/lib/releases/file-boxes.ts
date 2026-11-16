// Phase 203: the file boxes of a release's stages and Planning sections, as the reference has them:
// Planning's Impact details, Rollout plan, Backout plan and Checklist each have their own; Testing has
// Test cases and Issues found, UAT Test plans and Issues found, Deployment Issues found, and
// Development, Training, Review and Closure plain Attachments. Submission's are the release's own
// Attachments (no box). A file's box is its `slot`, "<stage>.<box>". Pure.
import { RELEASE_STAGE_LABEL } from "./stages";

export type FileBox = { stage: string; box: string; label: string; slot: string };

const box = (stage: string, key: string, label: string): FileBox => ({ stage, box: key, label, slot: `${stage}.${key}` });

export const RELEASE_FILE_BOXES: FileBox[] = [
  box("planning", "impactDetails", "Impact details"),
  box("planning", "rolloutPlan", "Rollout plan"),
  box("planning", "backoutPlan", "Backout plan"),
  box("planning", "checklist", "Checklist"),
  box("development", "attachments", "Attachments"),
  box("testing", "testCases", "Test cases"),
  box("testing", "issuesFound", "Issues found"),
  box("uat", "testPlans", "Test plans"),
  box("uat", "issuesFound", "Issues found"),
  box("deployment", "issuesFound", "Issues found"),
  box("training", "attachments", "Attachments"),
  box("review", "attachments", "Attachments"),
  box("closure", "attachments", "Attachments"),
];

/** The box a slot names, or null for an unknown one. */
export const fileBox = (slot: unknown): FileBox | null => RELEASE_FILE_BOXES.find((b) => b.slot === slot) ?? null;

/** A stage's boxes in the reference's order (none for Submission). */
export const boxesOf = (stage: string) => RELEASE_FILE_BOXES.filter((b) => b.stage === stage);

/** The stages that have boxes. */
export const FILE_STAGES = [...new Set(RELEASE_FILE_BOXES.map((b) => b.stage))];

/** A box's own name, never just "Attachments": "Testing: Test cases", "Development: Attachments". */
export const boxName = (b: FileBox) => `${RELEASE_STAGE_LABEL[b.stage] ?? b.stage}: ${b.label}`;

/** Which files a copy takes: the release's own (Attachments ticked) and the boxes of the stages whose Attachments are ticked. */
export function copyFileSelection(parts: Set<string>): { own: boolean; slots: string[] } {
  return { own: parts.has("attachments"), slots: RELEASE_FILE_BOXES.filter((b) => parts.has(`files:${b.stage}`)).map((b) => b.slot) };
}
