// Phase 206: who last updated each stage of a change or release, and when, as the reference says
// under each stage's details ("Last Updated By <name> on <date>"): the newest change to the stage's
// notes, its own schedule, the files in its boxes, or (Review) its Next review on, from the record's
// history. A stage nobody has touched says nothing.
import { db } from "@/lib/db";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";

export type StageUpdate = { by: string; at: Date };

export async function stageUpdates(kind: "change" | "release", id: string, stages: readonly string[]): Promise<Record<string, StageUpdate>> {
  const entityType = kind === "change" ? "Change" : "Release";
  const labels = kind === "change" ? CHANGE_STAGE_LABEL : RELEASE_STAGE_LABEL;
  const rows = await Promise.all(
    stages.map((stage) => {
      const label = labels[stage] ?? stage;
      return db.auditLog.findFirst({
        where: {
          entityType,
          entityId: id,
          OR: [
            // Its notes and its own schedule name the stage.
            { action: { in: [`${kind}.stage_note`, `${kind}.stage_schedule`] }, changes: { path: ["detail"], equals: label } },
            // A box's files name it first ("Testing: Test cases: plan.txt").
            { action: { in: ["attachment.added", "attachment.removed"] }, changes: { path: ["detail"], string_starts_with: `${label}: ` } },
            ...(stage === "review" ? [{ action: `${kind}.updated`, changes: { path: ["changes"], array_contains: [{ field: "nextReviewAt" }] } }] : []),
          ],
        },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, actorType: true, actor: { select: { name: true } } },
      });
    }),
  );
  const out: Record<string, StageUpdate> = {};
  stages.forEach((stage, i) => {
    const r = rows[i];
    if (r) out[stage] = { by: r.actor?.name ?? (r.actorType === "system" ? "System" : "Someone"), at: r.createdAt };
  });
  return out;
}
