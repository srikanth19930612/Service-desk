// Phase 267: a change's planned downtimes on the change calendar ("Showing: Planned downtimes"): the
// downtimes its Planning tab lists as the change's own (Phase 207's Downtime schedule): the downtime
// window from the change's own form, and the downtimes added there. Downtimes kept on releases or on CIs
// alone are left out. Only changes the person may see, not in the trash, within the site and services
// filters.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/** One downtime on the calendar. `form` marks the change's downtime window from its own form. */
export type CalendarDowntime = {
  key: string;
  changeNumber: number;
  changeTitle: string;
  description: string;
  type: string | null;
  start: Date;
  end: Date;
  cis: string[];
  services: string | null;
  form: boolean;
};

/**
 * The planned downtimes overlapping [from, to) of the changes in `scope`. One ending exactly at `from`
 * is outside the period, as its bar would be. The site filter goes by the change's site; the services
 * filter matches the downtime's own services affected or the change's.
 */
export async function changeDowntimesInPeriod(scope: Prisma.ChangeWhereInput, from: Date, to: Date, filters: { siteId?: string; service?: string } = {}): Promise<CalendarDowntime[]> {
  const changes: Prisma.ChangeWhereInput = { AND: [scope, { isDeleted: false }, ...(filters.siteId ? [{ siteId: filters.siteId }] : [])] };
  const service = filters.service ? { contains: filters.service, mode: "insensitive" as const } : null;
  const [own, forms] = await Promise.all([
    db.ciDowntime.findMany({
      where: {
        change: changes,
        scheduledStart: { lt: to },
        scheduledEnd: { gt: from },
        ...(service ? { OR: [{ servicesAffected: service }, { change: { servicesAffected: service } }] } : {}),
      },
      orderBy: { scheduledStart: "asc" },
      take: 500,
      include: { type: { select: { name: true } }, change: { select: { number: true, title: true } }, cis: { include: { ci: { select: { name: true } } } } },
    }),
    // The window from the change's own form: a start, and an end when one was given.
    db.change.findMany({
      where: {
        AND: [
          changes,
          ...(service ? [{ servicesAffected: service }] : []),
          { downtimeStart: { lt: to } },
          { OR: [{ downtimeEnd: { gt: from } }, { downtimeEnd: null, downtimeStart: { gte: from } }] },
        ],
      },
      orderBy: { downtimeStart: "asc" },
      take: 500,
      select: { id: true, number: true, title: true, servicesAffected: true, downtimeStart: true, downtimeEnd: true, downtimeType: { select: { name: true } } },
    }),
  ]);
  const out: CalendarDowntime[] = [
    ...own.map((d) => ({
      key: `downtime-${d.id}`,
      changeNumber: d.change!.number,
      changeTitle: d.change!.title,
      description: d.description,
      type: d.type?.name ?? null,
      start: d.scheduledStart,
      end: d.scheduledEnd,
      cis: d.cis.map((l) => l.ci.name),
      services: d.servicesAffected,
      form: false,
    })),
    ...forms.map((c) => ({
      key: `downtime-form-${c.id}`,
      changeNumber: c.number,
      changeTitle: c.title,
      description: "The change's downtime window",
      type: c.downtimeType?.name ?? null,
      start: c.downtimeStart!,
      end: c.downtimeEnd ?? c.downtimeStart!,
      cis: [],
      services: c.servicesAffected,
      form: true,
    })),
  ];
  return out.sort((a, b) => a.start.getTime() - b.start.getTime() || a.changeNumber - b.changeNumber);
}
