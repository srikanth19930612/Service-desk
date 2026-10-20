// Announcements made from a problem, change or release (its Announcements tab). They are
// ordinary announcements, shown in the console and, when public, in the portal, with a link
// back to the record.
import type * as z from "zod";
import type { AnnouncementSchema } from "@/lib/announcement-form";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";
import { formatDateTime } from "@/lib/time";

export type RecordKind = "problem" | "change" | "release";
const FIELD = { problem: "problemId", change: "changeId", release: "releaseId" } as const;

/** The record's announcements, newest first. */
export function recordAnnouncements(kind: RecordKind, id: string) {
  return db.announcement.findMany({
    where: { [FIELD[kind]]: id },
    orderBy: { startsAt: "desc" },
    include: { createdBy: { select: { name: true } }, type: { select: { name: true, color: true } } },
  });
}

/** "CH-6", "PB-3" or "RL-2" for a record. */
export async function recordRef(kind: RecordKind, number: number) {
  const itsm = await getSetting("itsm");
  return `${kind === "problem" ? itsm.problemPrefix : kind === "change" ? itsm.changePrefix : itsm.releasePrefix}${number}`;
}

/** What an announcement is about, for its page: the record's reference, title and address. */
export async function announcementAbout(a: { problemId: string | null; changeId: string | null; releaseId: string | null }) {
  const [kind, id] = a.problemId ? (["problem", a.problemId] as const) : a.changeId ? (["change", a.changeId] as const) : a.releaseId ? (["release", a.releaseId] as const) : [null, null];
  if (!kind || !id) return null;
  const row =
    kind === "problem"
      ? await db.problem.findUnique({ where: { id }, select: { number: true, title: true, isDeleted: true } })
      : kind === "change"
        ? await db.change.findUnique({ where: { id }, select: { number: true, title: true, isDeleted: true } })
        : await db.release.findUnique({ where: { id }, select: { number: true, title: true, isDeleted: true } });
  if (!row || row.isDeleted) return null;
  return { ref: await recordRef(kind, row.number), title: row.title, href: `/${kind}s/${row.number}` };
}

/**
 * Adds an announcement to the record, notes it in the record's history, and emails it to
 * `emailTo` (each address once; a reply does not land anywhere).
 */
export async function addRecordAnnouncement(
  kind: RecordKind,
  record: { id: string; number: number },
  data: z.output<typeof AnnouncementSchema> & { typeId: string | null; priorityId: string | null },
  actor: { id: string; name: string },
  emailTo: string[],
) {
  return db.$transaction(async (tx) => {
    const a = await tx.announcement.create({ data: { ...data, startsAt: data.startsAt!, [FIELD[kind]]: record.id, createdById: actor.id } });
    await recordWork(tx, { kind, id: record.id }, { id: actor.id, type: "user", name: actor.name }, "announcement.added", { detail: a.title });
    if (emailTo.length) {
      const ref = await recordRef(kind, record.number);
      const lines = [a.body, `From ${formatDateTime(a.startsAt)}${a.endsAt ? ` until ${formatDateTime(a.endsAt)}` : ""}.`, `About ${ref}.`];
      await enqueueEmail(
        {
          to: emailTo,
          subject: `Announcement: ${a.title.slice(0, 150)}`,
          text: `${a.title}\n\n${lines.join("\n\n")}`,
          html: renderEmailHtml(a.title, lines, a.showToRequesters ? { label: "Open the announcement", url: `${appUrl()}/portal/announcements/${a.id}` } : undefined),
          entityType: "Announcement",
          entityId: a.id,
        },
        tx,
      );
    }
    return a;
  });
}

/** Removes one of the record's announcements. */
export async function deleteRecordAnnouncement(kind: RecordKind, recordId: string, announcementId: string, actor: { id: string; name: string }) {
  await db.$transaction(async (tx) => {
    const a = await tx.announcement.findFirst({ where: { id: announcementId, [FIELD[kind]]: recordId }, select: { title: true } });
    if (!a) return;
    await tx.announcement.delete({ where: { id: announcementId } });
    await recordWork(tx, { kind, id: recordId }, { id: actor.id, type: "user", name: actor.name }, "announcement.deleted", { detail: a.title });
  });
}
