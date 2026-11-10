// Releases on a calendar (Phase 141; drawn over the change calendar in Phase 142).
import type { Prisma } from "@/generated/prisma/client";
import { NO_TYPE_COLOR, TypeChip, type CalendarEntry } from "@/components/schedule-calendar";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { formatDateTime } from "@/lib/time";

/** Scheduled releases that overlap [from, to): a release with only one of its two dates counts on that day. */
export function scheduledReleasesWhere(from: Date, to: Date): Prisma.ReleaseWhereInput {
  return {
    isDeleted: false,
    OR: [
      { scheduledStart: { lt: to }, scheduledEnd: { gte: from } },
      { scheduledStart: null, scheduledEnd: { gte: from, lt: to } },
      { scheduledEnd: null, scheduledStart: { gte: from, lt: to } },
    ],
  };
}

export const releaseCalendarInclude = {
  type: { select: { name: true, color: true } },
  status: { select: { name: true } },
  template: { select: { name: true } },
} as const;

/** A release as a calendar bar, in its type's colour, with the reference's hover card. */
export function releaseEntry(
  r: {
    id: string;
    number: number;
    title: string;
    stage: string;
    scheduledStart: Date | null;
    scheduledEnd: Date | null;
    createdAt: Date;
    type: { name: string; color: string | null } | null;
    status: { name: string };
    template: { name: string } | null;
  },
  prefix: string,
  options: { dashed?: boolean } = {},
): CalendarEntry {
  const ref = `${prefix}${r.number}`;
  const color = r.type?.color || NO_TYPE_COLOR;
  const start = (r.scheduledStart ?? r.scheduledEnd)!;
  const end = (r.scheduledEnd ?? r.scheduledStart)!;
  return {
    key: `release-${r.id}`,
    href: `/releases/${r.number}`,
    label: `${ref} ${r.title}`,
    color,
    start,
    end,
    dashed: options.dashed,
    card: (
      <>
        <div className="text-slate-500">
          {r.template?.name ?? "Release"} · {ref}
        </div>
        <div className="mt-0.5 font-semibold text-slate-900">{r.title}</div>
        <div className="mt-1">
          Status: {r.status.name} / {RELEASE_STAGE_LABEL[r.stage] ?? r.stage}
        </div>
        <div className="mt-2 border-t border-slate-100 pt-2">
          Schedule: {formatDateTime(start)} – {formatDateTime(end)}
        </div>
        <div>Created: {formatDateTime(r.createdAt)}</div>
        <div className="mt-1 flex items-center gap-1.5">
          Type: <TypeChip name={r.type?.name ?? "N/A"} color={color} />
        </div>
      </>
    ),
  };
}
