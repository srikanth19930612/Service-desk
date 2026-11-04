// What an approval level comes to once one of its approvers decides, by its rule. Shared by
// problem and release approval levels. Pure.
//
// Anyone - one approval approves the level, one rejection rejects it. Everyone - all must
// approve, any rejection rejects. First response - the first decision decides.
export type LevelRule = "ANYONE" | "EVERYONE" | "FIRST_RESPONSE";
export type Decision = "PENDING" | "APPROVED" | "REJECTED";

export const RULE_LABEL: Record<LevelRule, string> = { ANYONE: "Anyone to approve", EVERYONE: "Everyone to approve", FIRST_RESPONSE: "First response action" };

/** The level's outcome after `decision`, given every approver's status now (that one's included); null while it still waits. */
export function levelOutcome(rule: LevelRule, decision: "APPROVED" | "REJECTED", statuses: Decision[]): "APPROVED" | "REJECTED" | null {
  if (rule === "FIRST_RESPONSE" || rule === "ANYONE") return decision;
  if (statuses.some((s) => s === "REJECTED")) return "REJECTED";
  return statuses.every((s) => s === "APPROVED") ? "APPROVED" : null;
}
