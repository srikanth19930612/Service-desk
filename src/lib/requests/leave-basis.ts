// Phase 258: the reference's Delegate Request Ownership "based on" choices, and the history of a
// move (Phase 259: to a backup technician, or to unassigned). Pure.
import { formatDateTime } from "@/lib/time";

export type LeaveBasis = "created" | "due" | "assignment";

export const BASIS_LABEL: Record<LeaveBasis, string> = { created: "created date", due: "due date", assignment: "assignment time" };

/** The date a basis looks at; null when the request has none (no due date). */
export function basisDate(basis: LeaveBasis, dates: { createdAt: Date; dueAt: Date | null; at: Date }) {
  return basis === "created" ? dates.createdAt : basis === "due" ? dates.dueAt : dates.at;
}

/**
 * A move: from the technician (by name) to their backup (`toId`, `toName`), or to unassigned
 * (`toId` null) because they are on leave.
 */
export type LeaveMove = { technicianId: string; name: string; basis: LeaveBasis; date: Date; toId: string | null; toName: string | null };

/** Why a request moved, for its history (the technician by name, the basis and the date). */
export function movedReason(m: Pick<LeaveMove, "name" | "basis" | "date" | "toName">) {
  const when = `at the request's ${BASIS_LABEL[m.basis]} (${formatDateTime(m.date)})`;
  return m.toName ? `${m.name} is away ${when}, so it was given to their backup, ${m.toName}.` : `${m.name} is on leave ${when}, so it was moved to unassigned.`;
}

/** The history entry of a move: no personal values, the technicians' names, the basis and date. */
export const movedHistory = (m: LeaveMove) => ({
  reason: movedReason(m),
  changes: [{ field: "technicianId", label: "Technician", from: m.name, to: m.toName }],
});
