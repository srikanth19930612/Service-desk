// Phase 423: service contracts held with customers. The parts that need no database: the words
// for a contract's kind and billing, its status from its dates, whether it is in force at a
// moment, and the days its preventive visits are planned for. Pure.

export const SERVICE_CONTRACT_KINDS = {
  AMC: "AMC (annual maintenance)",
  CMC: "CMC (comprehensive maintenance)",
  OM: "O&M (operations and maintenance)",
  WARRANTY: "Warranty support",
  OTHER: "Other",
} as const;
export type ServiceContractKind = keyof typeof SERVICE_CONTRACT_KINDS;
export const KIND_SHORT: Record<ServiceContractKind, string> = { AMC: "AMC", CMC: "CMC", OM: "O&M", WARRANTY: "Warranty", OTHER: "Other" };

export const SERVICE_BILLING = {
  ONE_TIME: "Once",
  MONTHLY: "Every month",
  QUARTERLY: "Every quarter",
  HALF_YEARLY: "Every half year",
  YEARLY: "Every year",
} as const;
export type ServiceBilling = keyof typeof SERVICE_BILLING;

/** How a contract is named in lists and mails: SC-12. */
export const serviceContractRef = (number: number) => `SC-${number}`;

export const DAY_MS = 86_400_000;
/** A term's first and last day are kept as UTC midnights; half a day either side keeps the desk's own time zone from cutting off either. */
const GRACE_MS = DAY_MS / 2;

type Term = { startDate: Date; endDate: Date; canceledAt: Date | null };

export type ServiceContractState = "UPCOMING" | "ACTIVE" | "EXPIRING" | "EXPIRED" | "CANCELED";

/** Status from the dates, unless it was cancelled. "Ending soon" means inside the reminder period. */
export function serviceContractState(c: Term & { notifyDaysBefore: number }, now = new Date()): ServiceContractState {
  if (c.canceledAt) return "CANCELED";
  if (now.getTime() < c.startDate.getTime()) return "UPCOMING";
  if (now.getTime() >= c.endDate.getTime() + DAY_MS) return "EXPIRED";
  if (c.endDate.getTime() - now.getTime() <= c.notifyDaysBefore * DAY_MS) return "EXPIRING";
  return "ACTIVE";
}

export const SERVICE_CONTRACT_STATE_LABEL: Record<ServiceContractState, { label: string; color: string }> = {
  UPCOMING: { label: "Not started", color: "#2563eb" },
  ACTIVE: { label: "Active", color: "#16a34a" },
  EXPIRING: { label: "Ending soon", color: "#d97706" },
  EXPIRED: { label: "Ended", color: "#94a3b8" },
  CANCELED: { label: "Cancelled", color: "#dc2626" },
};

/** Whether the contract covers a moment: inside its term (with the grace above) and not cancelled by then. */
export function inForce(c: Term, at: Date): boolean {
  const t = at.getTime();
  if (t < c.startDate.getTime() - GRACE_MS || t >= c.endDate.getTime() + DAY_MS + GRACE_MS) return false;
  return !c.canceledAt || c.canceledAt.getTime() > t;
}
/** The widest term a contract in force at `at` can have: what a database query asks for before `inForce` decides. */
export const inForceWindow = (at: Date) => ({ startsBy: new Date(at.getTime() + GRACE_MS), endsFrom: new Date(at.getTime() - DAY_MS - GRACE_MS) });

/** Whole days in a term, counting its first and last day. */
export const termDays = (start: Date, end: Date) => Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;

/** How many visits a term holds: the yearly number by the length of the term; at least one when any are promised. */
export function visitCount(start: Date, end: Date, perYear: number): number {
  if (perYear <= 0 || end.getTime() < start.getTime()) return 0;
  return Math.max(1, Math.round((perYear * termDays(start, end)) / 365));
}

/** The days the visits fall on: spread evenly, each in the middle of its share of the term. */
export function planVisits(start: Date, end: Date, perYear: number): Date[] {
  const n = visitCount(start, end, perYear);
  const days = termDays(start, end);
  return Array.from({ length: n }, (_, i) => new Date(start.getTime() + Math.floor(((i + 0.5) * days) / n) * DAY_MS));
}

export type VisitState = "DONE" | "MISSED" | "DUE" | "PLANNED";
/** Days before its day that a visit counts as due (and its owner is told). */
export const VISIT_DUE_DAYS = 7;

/** A visit not done by the end of its day is missed; one within a week is due. */
export function visitState(v: { plannedFor: Date; doneOn: Date | null }, now = new Date()): VisitState {
  if (v.doneOn) return "DONE";
  if (now.getTime() >= v.plannedFor.getTime() + DAY_MS + GRACE_MS) return "MISSED";
  if (v.plannedFor.getTime() - now.getTime() <= VISIT_DUE_DAYS * DAY_MS) return "DUE";
  return "PLANNED";
}
export const VISIT_STATE_LABEL: Record<VisitState, { label: string; color: string }> = {
  DONE: { label: "Done", color: "#16a34a" },
  MISSED: { label: "Missed", color: "#dc2626" },
  DUE: { label: "Due", color: "#d97706" },
  PLANNED: { label: "Planned", color: "#64748b" },
};

/** A day as text (2027-04-01), as the forms and mails show it. */
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);