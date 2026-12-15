// Phase 371: the "approaching SLA violation" bands, shared by the Home widget and the request list
// it opens (`approaching=<minutes>`), so both count the same requests.
import type { Prisma } from "@/generated/prisma/client";

/** The reference's three bands: open requests due within 60, 60–120 and 120–180 minutes. */
export const SLA_BANDS = [60, 120, 180] as const;
export type SlaBand = (typeof SLA_BANDS)[number];
export const isSlaBand = (n: number): n is SlaBand => (SLA_BANDS as readonly number[]).includes(n);

/** Requests on the clock, not yet overdue, whose resolution falls due in the band ending `minutes` from now. */
export function approachingWhere(minutes: SlaBand, now: Date): Prisma.RequestWhereInput {
  const i = SLA_BANDS.indexOf(minutes);
  const lo = i === 0 ? 0 : SLA_BANDS[i - 1];
  return { slaPausedAt: null, isOverdue: false, resolutionDueAt: { gte: new Date(now.getTime() + lo * 60_000), lt: new Date(now.getTime() + minutes * 60_000) } };
}

/** Past the resolution target: marked overdue, or still open on the clock with the target gone by (the trend's Overdue line). */
export function missedWhere(now: Date): Prisma.RequestWhereInput {
  return { OR: [{ isOverdue: true }, { status: { statusType: "IN_PROGRESS" }, slaPausedAt: null, resolutionDueAt: { lt: now } }] };
}

/** Completed on a day as the dashboard dates it: resolved then, or closed then without a resolution time. */
export function completedInWhere(span: { gte: Date; lt: Date }): Prisma.RequestWhereInput {
  return { OR: [{ resolvedAt: span }, { resolvedAt: null, closedAt: span }] };
}
