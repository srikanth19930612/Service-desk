// Reading one announcement counts the view (the reference shows views per announcement).
import { db } from "@/lib/db";

/**
 * The live announcement, or null. Requesters, and anyone reading in the portal, only get ones
 * shown to requesters. Counts one view.
 */
export async function openAnnouncement(id: string, reader: { userType: string }, where: "console" | "portal") {
  const portal = where === "portal" || reader.userType !== "TECHNICIAN";
  const now = new Date();
  const a = await db.announcement.findFirst({
    where: { id, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }], ...(portal ? { showToRequesters: true } : {}) },
    include: { type: { select: { name: true, color: true } }, priority: { select: { name: true, color: true } }, createdBy: { select: { name: true } } },
  });
  if (!a) return null;
  await db.announcement.update({ where: { id }, data: { viewCount: { increment: 1 } } });
  return { ...a, viewCount: a.viewCount + 1 };
}

/**
 * The announcements running now in the console, newest first, under the same rules as
 * openAnnouncement: people who are not technicians only get ones shown to requesters.
 * Listing does not count views.
 */
export async function listConsoleAnnouncements(reader: { userType: string }) {
  const now = new Date();
  return db.announcement.findMany({
    where: { startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }], ...(reader.userType !== "TECHNICIAN" ? { showToRequesters: true } : {}) },
    orderBy: [{ startsAt: "desc" }],
    take: 200,
    select: { id: true, title: true, startsAt: true, endsAt: true, type: { select: { name: true, color: true } } },
  });
}
