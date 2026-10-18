import { appTimeZone } from "@/lib/time";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { BusinessCalendar } from "./business-hours";

type Tx = Prisma.TransactionClient | typeof db;

const DEFAULT_TZ = appTimeZone();
const FALLBACK_DAYS = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  isWorkingDay: weekday >= 1 && weekday <= 5,
  startMinute: 540,
  endMinute: 1080,
}));

/** Working calendar for a site: its hours and holidays, or the defaults. */
export async function loadCalendar(siteId: string | null | undefined, tx: Tx = db): Promise<BusinessCalendar> {
  const site = siteId ? await tx.site.findUnique({ where: { id: siteId } }) : null;
  // Sequential on purpose: this may run inside a transaction (single connection).
  const hours = await tx.operationalHours.findFirst({
    where: site?.operationalHoursId ? { id: site.operationalHoursId } : { isDefault: true },
    include: { days: true, exceptions: true },
  });
  const holidayGroup = await tx.holidayGroup.findFirst({
    where: site?.holidayGroupId ? { id: site.holidayGroupId } : { isDefault: true },
    include: { holidays: true },
  });
  return {
    timeZone: site?.timeZone ?? DEFAULT_TZ,
    is24x7: hours?.is24x7 ?? false,
    days: hours?.days.length ? hours.days : FALLBACK_DAYS,
    holidays: (holidayGroup?.holidays ?? []).map((h) => ({ date: h.date.toISOString().slice(0, 10), recurring: h.recurring })),
    exceptions: (hours?.exceptions ?? []).map((e) => ({ date: e.date.toISOString().slice(0, 10), isWorkingDay: e.isWorkingDay, startMinute: e.startMinute, endMinute: e.endMinute })),
  };
}
