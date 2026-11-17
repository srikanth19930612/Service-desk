// Phases 203 and 204: the file boxes of a release's or a change's stages and Planning sections, as
// the reference has them. A file's box is its `slot`, "<stage>.<box>"; the record's own Attachments
// (Submission's) have none. Pure.
//
// A release: Planning's four sections; Development, Training, Review and Closure "Attachments";
// Testing "Test cases" and "Issues found"; UAT "Test plans" and "Issues found"; Deployment "Issues found".
// A change: Planning's four sections; Implementation, Review and Close "Attachments"; UAT "Test plans"
// and "Issues"; Release "Issues". CAB evaluation has none.
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";

export type BoxKind = "release" | "change";
export type FileBox = { kind: BoxKind; stage: string; box: string; label: string; slot: string };
export const isBoxKind = (k: unknown): k is BoxKind => k === "release" || k === "change";

const box = (kind: BoxKind, stage: string, key: string, label: string): FileBox => ({ kind, stage, box: key, label, slot: `${stage}.${key}` });
const planning = (kind: BoxKind) => [
  box(kind, "planning", "impactDetails", "Impact details"),
  box(kind, "planning", "rolloutPlan", "Rollout plan"),
  box(kind, "planning", "backoutPlan", "Backout plan"),
  box(kind, "planning", "checklist", "Checklist"),
];

export const FILE_BOXES: Record<BoxKind, FileBox[]> = {
  release: [
    ...planning("release"),
    box("release", "development", "attachments", "Attachments"),
    box("release", "testing", "testCases", "Test cases"),
    box("release", "testing", "issuesFound", "Issues found"),
    box("release", "uat", "testPlans", "Test plans"),
    box("release", "uat", "issuesFound", "Issues found"),
    box("release", "deployment", "issuesFound", "Issues found"),
    box("release", "training", "attachments", "Attachments"),
    box("release", "review", "attachments", "Attachments"),
    box("release", "closure", "attachments", "Attachments"),
  ],
  change: [
    ...planning("change"),
    box("change", "implementation", "attachments", "Attachments"),
    box("change", "uat", "testPlans", "Test plans"),
    box("change", "uat", "issues", "Issues"),
    box("change", "release", "issues", "Issues"),
    box("change", "review", "attachments", "Attachments"),
    box("change", "close", "attachments", "Attachments"),
  ],
};

/** The box a slot names on that kind of record, or null for an unknown one. */
export const stageFileBox = (kind: BoxKind, slot: unknown): FileBox | null => FILE_BOXES[kind].find((b) => b.slot === slot) ?? null;

/** A stage's boxes in the reference's order (none for Submission). */
export const stageBoxes = (kind: BoxKind, stage: string) => FILE_BOXES[kind].filter((b) => b.stage === stage);

/** A box's own name, never just "Attachments": "Testing: Test cases", "Implementation: Attachments". */
export const boxName = (b: FileBox) => `${(b.kind === "change" ? CHANGE_STAGE_LABEL : RELEASE_STAGE_LABEL)[b.stage] ?? b.stage}: ${b.label}`;
