// Phase 373: the software page's filters, which the Software dashboard's links set: the compliance
// status and the category of the titles, and the licences expiring within 30 days. Pure, shared by
// the page, the dashboard and the tests.
import type { ComplianceRow } from "./software";

export const COMPLIANCE_LABEL: Record<ComplianceRow["status"], string> = {
  OK: "In order",
  SPARE: "Spare seats",
  UNDER_LICENSED: "More installs than seats",
  NO_LICENCE: "Installed without a licence",
  PROHIBITED_INSTALLED: "Not-allowed software installed",
};
export const COMPLIANCE_STATUSES = Object.keys(COMPLIANCE_LABEL) as ComplianceRow["status"][];
/** Days ahead in which a licence counts as expiring. */
export const EXPIRING_DAYS = 30;

/** Phase 405: `q` are words in a title's or a licence's name (the search's "Show all" link sets them); "" for none. */
export type SoftwareFilter = { compliance: ComplianceRow["status"] | ""; category: string; licences: "expiring" | ""; q: string };
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export function softwareFilterOf(sp: Record<string, string | string[] | undefined>): SoftwareFilter {
  const c = typeof sp.compliance === "string" && (COMPLIANCE_STATUSES as string[]).includes(sp.compliance) ? (sp.compliance as ComplianceRow["status"]) : "";
  const category = typeof sp.category === "string" && (sp.category === "none" || ID.test(sp.category)) ? sp.category : "";
  return { compliance: c, category, licences: sp.licences === "expiring" ? "expiring" : "", q: typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "" };
}

/** Phase 405: true when a name holds the filter's words, whatever their case. */
export const softwareNameMatches = (name: string, q: string) => !q || name.toLowerCase().includes(q.toLowerCase());

export function softwareHref(f: Partial<SoftwareFilter>): string {
  const q = new URLSearchParams();
  for (const k of ["compliance", "category", "licences", "q"] as const) if (f[k]) q.set(k, f[k]!);
  const s = q.toString();
  return s ? `/assets/software?${s}` : "/assets/software";
}

/** A licence still live (as the compliance check reads it) that ends within EXPIRING_DAYS, as the page marks "soon". */
export function expiringWindow(now: Date): { gte: Date; lt: Date } {
  return { gte: now, lt: new Date(now.getTime() + EXPIRING_DAYS * 86_400_000) };
}
