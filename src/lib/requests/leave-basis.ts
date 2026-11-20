// Phase 258: the reference's Delegate Request Ownership "based on" choices, and the history of a
// move. Pure.
import { formatDateTime } from "@/lib/time";

export type LeaveBasis = "created" | "due" | "assignment";

export const BASIS_LABEL: Record<LeaveBasis, string> = { created: "created date", due: "due date", assignment: "assignment time" };

/** The date a basis looks at; null when the request has none (no due date). */
export function basisDate(basis: LeaveBasis, dates: { createdAt: Date; dueAt: Date | null; at: Date }) {
  return basis === "created" ? dates.createdAt : basis === "due" ? dates.dueAt : dates.at;
}

/** Why a request moved, for its history (the technician by name, the basis and the date). */
export const movedReason = (name: string, basis: LeaveBasis, date: Date) => `${name} is on leave at the request's ${BASIS_LABEL[basis]} (${formatDateTime(date)}), so it was moved to unassigned.`;

export type LeaveMove = { technicianId: string; name: string; basis: LeaveBasis; date: Date };

/** The history entry of a move: no personal values, the technician's name, the basis and date. */
export const movedHistory = (m: LeaveMove) => ({
  reason: movedReason(m.name, m.basis, m.date),
  changes: [{ field: "technicianId", label: "Technician", from: m.name, to: null }],
});
