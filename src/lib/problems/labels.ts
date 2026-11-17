// Problem status keys and display labels (no database access; safe anywhere).
export const PROBLEM_STATUSES = ["OPEN", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED", "CANCELLED"] as const;
export type ProblemStatusKey = (typeof PROBLEM_STATUSES)[number];

export const PROBLEM_STATUS_LABEL: Record<ProblemStatusKey, { label: string; color: string }> = {
  OPEN: { label: "Open", color: "#2563eb" },
  IN_PROGRESS: { label: "In progress", color: "#7c3aed" },
  PENDING: { label: "Pending", color: "#d97706" },
  RESOLVED: { label: "Resolved", color: "#16a34a" },
  CLOSED: { label: "Closed", color: "#475569" },
  CANCELLED: { label: "Cancelled", color: "#94a3b8" },
};

/** A problem's approval status as the list shows it (and sorts it, Phase 210). */
export const PROBLEM_APPROVAL_LABEL: Record<string, string> = { NOT_CONFIGURED: "Not configured", PENDING: "Pending approval", APPROVED: "Approved", REJECTED: "Rejected" };
