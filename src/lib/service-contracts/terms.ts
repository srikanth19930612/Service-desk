// Phase 423: service contracts held with customers. The parts that need no database: the words
// for a contract's kind and billing, its status from its dates, whether it is in force at a
// moment, and the days its preventive visits are planned for. Pure: the contract form in the
// browser reads this file too.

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

// Phase 429: the contract form in six steps. The choices its steps offer and what follows from
// its numbers: the visit cycles, the tax and the total, the reminder day and the notice deadline.

export const SPARES_COVER = {
  INCLUDED: "Included",
  CONSUMABLES: "Consumables only",
  CAPPED: "Included up to a limit",
  EXCLUDED: "Excluded: billed at actuals",
} as const;
export type SparesCover = keyof typeof SPARES_COVER;

export const LABOUR_COVER = {
  BOTH: "Labour and travel included",
  LABOUR: "Labour included, travel billed",
  NONE: "Both billed at actuals",
} as const;
export type LabourCover = keyof typeof LABOUR_COVER;

export const SUPPORT_HOURS = {
  "24X7": "24 × 7",
  "24X5": "Round the clock on working days",
  BUSINESS: "The site's working hours",
} as const;
export type SupportHours = keyof typeof SUPPORT_HOURS;

/** How the clock of a contract's SLAs runs for its support hours (the fields of an SLA). */
export function supportClock(hours: SupportHours | null | undefined) {
  if (hours === "24X7") return { ignoreOperationalHours: true, includeHolidays: true, includeWeekends: true };
  if (hours === "24X5") return { ignoreOperationalHours: true, includeHolidays: false, includeWeekends: false };
  return { ignoreOperationalHours: false, includeHolidays: false, includeWeekends: false };
}

export const TICKET_INTAKE = {
  DESK: "Service desk (portal, email and phone)",
  PORTAL: "Customer portal",
  EMAIL: "Email",
  PHONE: "Phone",
} as const;
export type TicketIntake = keyof typeof TICKET_INTAKE;

/** Visit cycles: a visit every so many months from the first planned visit. */
export const VISIT_FREQUENCY = {
  MONTHLY: { label: "Monthly", months: 1 },
  BI_MONTHLY: { label: "Every two months", months: 2 },
  QUARTERLY: { label: "Quarterly", months: 3 },
  HALF_YEARLY: { label: "Half-yearly", months: 6 },
  YEARLY: { label: "Yearly", months: 12 },
} as const;
export type VisitFrequency = keyof typeof VISIT_FREQUENCY;

export const INVOICE_TIMING = { ADVANCE: "In advance", ARREARS: "In arrears" } as const;
export type InvoiceTiming = keyof typeof INVOICE_TIMING;

export const RENEWAL_METHOD = {
  MANUAL: "Manual review",
  AUTO: "Renews automatically unless notice is given",
  NONE: "Ends with the term",
} as const;
export type RenewalMethod = keyof typeof RENEWAL_METHOD;

/** The most visits one contract plans by cycle (cycles by sites). */
export const MAX_PLANNED_VISITS = 1500;

/**
 * The days of the visit cycles: the first planned visit, then the same day of the month every
 * `months` months up to the term's last day. A month too short for that day takes its last day.
 */
export function cycleDates(first: Date, end: Date, months: number): Date[] {
  if (!(months >= 1) || end.getTime() < first.getTime()) return [];
  const day = first.getUTCDate();
  const out: Date[] = [];
  for (let k = 0; k < 5000; k++) {
    const month = first.getUTCMonth() + k * months;
    const last = new Date(Date.UTC(first.getUTCFullYear(), month + 1, 0)).getUTCDate();
    const at = new Date(Date.UTC(first.getUTCFullYear(), month, Math.min(day, last)));
    if (at.getTime() > end.getTime()) break;
    out.push(at);
  }
  return out;
}

/** The tax on a value at a rate in percent, and the total with it, to the paisa. Null without a value. */
export function withTax(value: number | null | undefined, ratePercent: number | null | undefined): { tax: number; total: number } | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const rate = ratePercent !== null && ratePercent !== undefined && Number.isFinite(ratePercent) ? ratePercent : 0;
  const tax = Math.round(value * rate) / 100;
  return { tax, total: Math.round((value + tax) * 100) / 100 };
}

/** The day so many days before a term's last day: the reminder day, or the last day to give notice. */
export const daysBeforeEnd = (end: Date, days: number) => new Date(end.getTime() - Math.max(0, days) * DAY_MS);

/** 90 as "1 h 30 min", 2880 as "2 d": a target's minutes in words. */
export function minutesText(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !(minutes > 0)) return "—";
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  return [d ? `${d} d` : "", h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}