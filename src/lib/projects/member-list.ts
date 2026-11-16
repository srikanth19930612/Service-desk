// Phase 185: a project's Members tab as the reference has it: Delete, Assign Project Role and Assign
// User Status on the selected members, and the words each one reports. Pure.

export const MEMBER_OPS = ["delete", "role", "status"] as const;
export type MemberOp = (typeof MEMBER_OPS)[number];
export const isMemberOp = (v: unknown): v is MemberOp => typeof v === "string" && (MEMBER_OPS as readonly string[]).includes(v);

/** The reference's two user statuses. */
export const MEMBER_STATUSES = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
] as const;
export const memberStatusLabel = (active: boolean) => (active ? "Active" : "Inactive");

const DONE_WORD: Record<MemberOp, string> = { delete: "removed", role: "given the role", status: "updated" };

/** "2 member(s) removed. 1 could not be removed: The project manager stays a member ..." */
export function memberBulkMessage(op: MemberOp, done: number, skipped: number, reason?: string) {
  const word = DONE_WORD[op];
  const rest = skipped ? ` ${skipped} could not be ${op === "role" ? "given it" : word}${reason ? `: ${reason}` : "."}` : "";
  return `${done} member(s) ${word}.${rest}`;
}

/**
 * The owners offered on the project's forms: active members first, then those on the bench
 * marked "(inactive)" so a task or milestone keeps the owner it has. Pure.
 */
export function ownerOptions(members: { isActive: boolean; user: { id: string; name: string } }[]) {
  return [...members.filter((m) => m.isActive), ...members.filter((m) => !m.isActive)].map((m) => ({ value: m.user.id, label: m.isActive ? m.user.name : `${m.user.name} (inactive)` }));
}
