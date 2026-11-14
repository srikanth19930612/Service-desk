// Purchase order statuses as people read them (pure: the list's views and its custom view columns
// use them in the browser too).
export const PURCHASE_STATUS_LABEL = {
  DRAFT: { label: "Draft", color: "#94a3b8" },
  PENDING_APPROVAL: { label: "Waiting for approval", color: "#d97706" },
  APPROVED: { label: "Approved", color: "#16a34a" },
  REJECTED: { label: "Rejected", color: "#dc2626" },
  ORDERED: { label: "Ordered", color: "#2563eb" },
  PARTLY_RECEIVED: { label: "Partly received", color: "#7c3aed" },
  RECEIVED: { label: "Received", color: "#475569" },
  CLOSED: { label: "Closed", color: "#334155" },
  CANCELLED: { label: "Cancelled", color: "#94a3b8" },
} as const;
export type PurchaseStatusKey = keyof typeof PURCHASE_STATUS_LABEL;
export const PURCHASE_STATUSES = Object.keys(PURCHASE_STATUS_LABEL) as PurchaseStatusKey[];
