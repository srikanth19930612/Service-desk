// Who may read an announcement, and the readers built on that one rule. Reading one counts
// the view (the reference shows views per announcement).
//
// Private: technicians only. Public: technicians and the portal. Shared: the technicians and
// requesters in the user groups and technician groups it is shared with, or every technician
// when shared with all of them. Whoever made an announcement can always read it in the console.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export type AnnouncementReader = { id: string; userType: string };
export type Audience = "console" | "portal";
export type AnnouncementAccess = "PRIVATE" | "PUBLIC" | "SHARED";

export const ACCESS_LABEL: Record<AnnouncementAccess, string> = { PRIVATE: "Private", PUBLIC: "Public", SHARED: "Shared" };

/** The portal rule applies to people who are not technicians wherever they read. */
export const readsAsPortal = (reader: { userType: string }, where: Audience) => where === "portal" || reader.userType !== "TECHNICIAN";

/** Running now: started, and not ended. */
export const liveWhere = (now = new Date()): Prisma.AnnouncementWhereInput => ({ startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] });

/** The announcements `reader` may read, in the console or the portal. */
export function announcementVisibleWhere(reader: AnnouncementReader, where: Audience): Prisma.AnnouncementWhereInput {
  const member = { members: { some: { userId: reader.id } } };
  if (readsAsPortal(reader, where)) {
    return { OR: [{ access: "PUBLIC" }, { access: "SHARED", shares: { some: { userGroup: member } } }] };
  }
  return {
    OR: [
      { access: { in: ["PRIVATE", "PUBLIC"] } },
      { createdById: reader.id },
      { access: "SHARED", shareAllTechnicians: true },
      { access: "SHARED", shares: { some: { OR: [{ technicianGroup: member }, { userGroup: member }] } } },
    ],
  };
}

/** May `reader` read this announcement (running or not)? */
export async function canSeeAnnouncement(reader: AnnouncementReader, id: string, where: Audience) {
  return (await db.announcement.count({ where: { AND: [{ id }, announcementVisibleWhere(reader, where)] } })) > 0;
}

/** The live announcement when the reader may read it, or null. Counts one view. */
export async function openAnnouncement(id: string, reader: AnnouncementReader, where: Audience) {
  const a = await db.announcement.findFirst({
    where: { AND: [{ id }, liveWhere(), announcementVisibleWhere(reader, where)] },
    include: {
      type: { select: { name: true, color: true } },
      priority: { select: { name: true, color: true } },
      createdBy: { select: { name: true } },
      shares: { select: { userGroup: { select: { name: true } }, technicianGroup: { select: { name: true } } } },
      followers: { where: { userId: reader.id }, select: { userId: true } },
    },
  });
  if (!a) return null;
  await db.announcement.update({ where: { id }, data: { viewCount: { increment: 1 } } });
  return { ...a, viewCount: a.viewCount + 1, following: a.followers.length > 0 };
}

/** Who it is shared with, for its page: "All technicians", then the groups by name. */
export function sharedWithNames(a: { shareAllTechnicians: boolean; shares: { userGroup: { name: string } | null; technicianGroup: { name: string } | null }[] }) {
  return [...(a.shareAllTechnicians ? ["All technicians"] : []), ...a.shares.map((s) => s.technicianGroup?.name ?? s.userGroup?.name).filter((n): n is string => Boolean(n)).sort()];
}

/**
 * The Home list: the announcements running now that the reader may read, newest first, with
 * what the reference shows per row (module, access level, comments, following). Listing does
 * not count views.
 */
export async function listConsoleAnnouncements(reader: AnnouncementReader) {
  return db.announcement.findMany({
    where: { AND: [liveWhere(), announcementVisibleWhere(reader, "console")] },
    orderBy: [{ startsAt: "desc" }],
    take: 200,
    select: {
      id: true,
      title: true,
      startsAt: true,
      endsAt: true,
      isBanner: true,
      viewCount: true,
      access: true,
      createdBy: { select: { name: true } },
      type: { select: { name: true, color: true } },
      priority: { select: { name: true, color: true } },
      request: { select: { number: true, kind: true, subject: true } },
      problem: { select: { number: true, title: true } },
      change: { select: { number: true, title: true } },
      release: { select: { number: true, title: true } },
      followers: { where: { userId: reader.id }, select: { userId: true } },
      _count: { select: { comments: true } },
    },
  });
}

/** The announcements running now that a requester may read (the portal's list, home widget and search). */
export function listPortalAnnouncements(reader: AnnouncementReader, opts: { q?: string; take?: number } = {}) {
  const q = opts.q?.trim();
  return db.announcement.findMany({
    where: {
      AND: [
        liveWhere(),
        announcementVisibleWhere(reader, "portal"),
        ...(q ? [{ OR: [{ title: { contains: q, mode: "insensitive" as const } }, { body: { contains: q, mode: "insensitive" as const } }] }] : []),
      ],
    },
    orderBy: [{ startsAt: "desc" }],
    take: opts.take ?? 200,
    select: { id: true, title: true, body: true, startsAt: true, endsAt: true, type: { select: { name: true, color: true } }, followers: { where: { userId: reader.id }, select: { userId: true } } },
  });
}

/** Live banners the reader may read, in the console or the portal. */
export function bannerAnnouncements(reader: AnnouncementReader, where: Audience) {
  return db.announcement.findMany({
    where: { AND: [{ isBanner: true }, liveWhere(), announcementVisibleWhere(reader, where)] },
    orderBy: [{ startsAt: "desc" }],
    take: 3,
    select: { id: true, title: true, priority: { select: { name: true, color: true } } },
  });
}
