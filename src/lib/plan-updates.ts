// Phase 201: who last changed each Planning section of a change or release, and when, as the
// reference shows above each one ("Updated by <name> on <date>"): the latest edit in the record's
// history that changed that field. A plan filled in by a template when the record was made, or by
// Copy release, has no such edit, so its section shows no line until someone changes it.
import { db } from "@/lib/db";

export type PlanUpdate = { by: string; at: Date };

/** The planning fields as the reference lists them on both records. */
export const PLAN_SECTIONS = [
  { key: "impactDetails", label: "Impact details" },
  { key: "rolloutPlan", label: "Rollout plan" },
  { key: "backoutPlan", label: "Backout plan" },
  { key: "checklist", label: "Checklist" },
] as const;

export type PlanField = (typeof PLAN_SECTIONS)[number]["key"];

export async function planUpdates(kind: "change" | "release", id: string): Promise<Partial<Record<PlanField, PlanUpdate>>> {
  const entityType = kind === "change" ? "Change" : "Release";
  // One look per field at the newest edit that changed it (the history stores { changes: [{ field, ... }] }).
  const rows = await Promise.all(
    PLAN_SECTIONS.map((s) =>
      db.auditLog.findFirst({
        where: { entityType, entityId: id, action: `${kind}.updated`, changes: { path: ["changes"], array_contains: [{ field: s.key }] } },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, actorType: true, actor: { select: { name: true } } },
      }),
    ),
  );
  const out: Partial<Record<PlanField, PlanUpdate>> = {};
  PLAN_SECTIONS.forEach((s, i) => {
    const r = rows[i];
    if (r) out[s.key] = { by: r.actor?.name ?? (r.actorType === "system" ? "System" : "Someone"), at: r.createdAt };
  });
  return out;
}
