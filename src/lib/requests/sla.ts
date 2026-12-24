// SLA clock. Policy:
// - On creation the first matching active SLA (by sortOrder, same kind, same or any site) applies.
//   Due dates = creation time + target, counted in the site's business hours unless the SLA says 24x7.
// - Entering a stop-timer status pauses the clock and stores the business minutes left.
//   Leaving it resumes: due = now + minutes left. Time on hold is therefore not counted.
// - If later edits make a different SLA match, the new targets are counted from the creation time
//   (time previously spent on hold is not credited back). The same SLA re-matching changes nothing.
// - Overdue flags and escalations are set by the worker (see checkSlaBreaches), each level once.
import type { Prisma, Sla } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { addBusinessMinutes, businessMinutesBetween, type BusinessCalendar, type ClockOptions } from "./business-hours";
import { storedCriteriaMatch, type CriteriaSubject } from "./criteria";

type Tx = Prisma.TransactionClient | typeof db;

export type SlaTargets = Pick<Sla, "responseMinutes" | "resolutionMinutes" | "ignoreOperationalHours" | "includeHolidays"> & Partial<Pick<Sla, "includeWeekends">>;

export type SlaState = {
  responseDueAt: Date | null;
  resolutionDueAt: Date | null;
  firstRespondedAt: Date | null;
  slaPausedAt: Date | null;
  slaRemainingMinutes: number | null;
  slaResponseRemainingMinutes: number | null;
};

const clockOptions = (sla: SlaTargets): ClockOptions => ({
  ignoreOperationalHours: sla.ignoreOperationalHours,
  includeHolidays: sla.includeHolidays,
  includeWeekends: sla.includeWeekends ?? true,
});

/** Due dates for a clock that starts at `start`. */
export function computeDueDates(start: Date, sla: SlaTargets, cal: BusinessCalendar) {
  const opts = clockOptions(sla);
  return {
    responseDueAt: sla.responseMinutes ? addBusinessMinutes(start, sla.responseMinutes, cal, opts) : null,
    resolutionDueAt: addBusinessMinutes(start, sla.resolutionMinutes, cal, opts),
  };
}

/** Stops the clock: remembers how much business time is left. No-op when already paused. */
export function pauseClock(state: SlaState, now: Date, sla: SlaTargets | null, cal: BusinessCalendar): Partial<SlaState> {
  if (state.slaPausedAt) return {};
  const opts = sla ? clockOptions(sla) : {};
  return {
    slaPausedAt: now,
    slaRemainingMinutes: state.resolutionDueAt ? businessMinutesBetween(now, state.resolutionDueAt, cal, opts) : null,
    slaResponseRemainingMinutes:
      state.responseDueAt && !state.firstRespondedAt ? businessMinutesBetween(now, state.responseDueAt, cal, opts) : null,
  };
}

/** Restarts the clock with the stored remaining time. No-op when not paused. */
export function resumeClock(state: SlaState, now: Date, sla: SlaTargets | null, cal: BusinessCalendar): Partial<SlaState> {
  if (!state.slaPausedAt) return {};
  const opts = sla ? clockOptions(sla) : {};
  const patch: Partial<SlaState> = { slaPausedAt: null, slaRemainingMinutes: null, slaResponseRemainingMinutes: null };
  // A clock that had already run out stays where it was (still overdue).
  if (state.resolutionDueAt && state.slaRemainingMinutes != null && state.slaRemainingMinutes > 0) {
    patch.resolutionDueAt = addBusinessMinutes(now, state.slaRemainingMinutes, cal, opts);
  }
  if (state.responseDueAt && !state.firstRespondedAt && state.slaResponseRemainingMinutes != null && state.slaResponseRemainingMinutes > 0) {
    patch.responseDueAt = addBusinessMinutes(now, state.slaResponseRemainingMinutes, cal, opts);
  }
  return patch;
}

/**
 * A service request's SLA under Request settings: CONDITION uses the match; USER the pick (or
 * none); BOTH the pick, else the match, and the match when `conditionWins` and both exist.
 * `chosen` says the SLA in force is the person's pick. Pure.
 */
export function serviceSla<T extends { id: string }>(mode: "CONDITION" | "USER" | "BOTH", conditionWins: boolean, picked: T | null, matched: T | null) {
  if (mode === "CONDITION") return { sla: matched, chosen: false };
  if (mode === "USER") return { sla: picked, chosen: Boolean(picked) };
  if (picked && !(matched && conditionWins)) return { sla: picked, chosen: true };
  return { sla: matched, chosen: false };
}

/** An active service request SLA the person may pick (any site's, or the request's site's). */
export async function pickableSla(tx: Tx, id: string | null | undefined, siteId: string | null) {
  if (!id) return null;
  return tx.sla.findFirst({ where: { id, isActive: true, kind: "SERVICE_REQUEST", ownerContractId: null, OR: [{ siteId: null }, ...(siteId ? [{ siteId }] : [])] } });
}

/**
 * First active SLA whose criteria match, by sortOrder. Phase 423: a request under a service
 * contract looks first among the SLAs its contract names; an SLA named by any service contract is
 * kept for requests under those contracts, so it never matches anything else. Phase 429: so is
 * an SLA a contract made from its own priority targets (`ownerContractId`).
 */
export async function matchSla(
  tx: Tx,
  kind: "INCIDENT" | "SERVICE_REQUEST",
  siteId: string | null,
  subject: CriteriaSubject,
  serviceContractId?: string | null,
): Promise<Sla | null> {
  const applies = { isActive: true, kind, OR: [{ siteId: null }, ...(siteId ? [{ siteId }] : [])] };
  const orderBy = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }];
  if (serviceContractId) {
    // Phase 429: the SLAs the contract keeps for its priority targets come first, for a request of
    // either kind; then the ones it names.
    const own = await tx.sla.findMany({ where: { isActive: true, ownerContractId: serviceContractId, OR: applies.OR }, orderBy });
    for (const sla of own) if (storedCriteriaMatch(sla.criteria, subject)) return sla;
    const named = await tx.sla.findMany({ where: { ...applies, ownerContractId: null, serviceContracts: { some: { contractId: serviceContractId } } }, orderBy });
    for (const sla of named) if (storedCriteriaMatch(sla.criteria, subject)) return sla;
  }
  // An SLA a contract keeps or names is never for a request outside that contract.
  const slas = await tx.sla.findMany({ where: { ...applies, ownerContractId: null, serviceContracts: { none: {} } }, orderBy });
  for (const sla of slas) {
    // Phase 289: an SLA whose conditions cannot be read matches nothing (not every request).
    if (storedCriteriaMatch(sla.criteria, subject)) return sla;
  }
  return null;
}
