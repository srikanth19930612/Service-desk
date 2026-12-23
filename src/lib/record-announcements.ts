// Announcements made from a request, problem, change or release (its Announcements tab). They are
// ordinary announcements, shown in the console and, when public, in the portal, with a link
// back to the record.
import type * as z from "zod";
import { saveShares, type AnnouncementSchema, type AnnouncementShares } from "@/lib/announcement-form";
import { announcementVisibleWhere, type AnnouncementReader } from "@/lib/announcements";
import { db } from "@/lib/db";
import { appUrl, renderEmailHtml } from "@/lib/mail/outbox";
import { enqueueEmailFor } from "@/lib/mail/personal";
import { recordHistory } from "@/lib/requests/history";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";
import { formatDateTimeFor } from "@/lib/time";
import { mailReadyHtml } from "@/lib/rich-text/mail-html";
import { sanitizeRichHtml } from "@/lib/rich-text/sanitize";

export type RecordKind = "request" | "problem" | "change" | "release";
const FIELD = { request: "requestId", problem: "problemId", change: "changeId", release: "releaseId" } as const;
type RecordRow = { id: string; number: number; kind?: "INCIDENT" | "SERVICE_REQUEST" };

/** The record's announcements, newest first. */
export function recordAnnouncements(kind: RecordKind, id: string, reader: AnnouncementReader) {
  // Only those the viewer may read: a Shared one stays hidden from people outside its groups.
  return db.announcement.findMany({
    where: { AND: [{ [FIELD[kind]]: id }, announcementVisibleWhere(reader, "console")] },
    orderBy: { startsAt: "desc" },
    include: { createdBy: { select: { name: true } }, type: { select: { name: true, color: true } }, _count: { select: { comments: true } } },
  });
}

/** "CH-6", "PB-3", "RL-2", or the request's own reference, for a record. */
export async function recordRef(kind: RecordKind, row: { number: number; kind?: "INCIDENT" | "SERVICE_REQUEST" }) {
  if (kind === "request") return formatRef({ number: row.number, kind: row.kind ?? "INCIDENT" }, await getSetting("requests"));
  const itsm = await getSetting("itsm");
  return `${kind === "problem" ? itsm.problemPrefix : kind === "change" ? itsm.changePrefix : itsm.releasePrefix}${row.number}`;
}

/** The record's history: the request's own, or the work history of the others. */
async function noteInHistory(tx: Parameters<typeof recordWork>[0], kind: RecordKind, id: string, actor: { id: string; name: string }, action: string, title: string) {
  if (kind === "request") await recordHistory(tx as never, id, { id: actor.id, type: "user" }, action, { title });
  else await recordWork(tx, { kind, id }, { id: actor.id, type: "user", name: actor.name }, action, { detail: title });
}

/** What an announcement is about, for its page: the record's reference, title and address. */
export async function announcementAbout(a: { requestId?: string | null; problemId: string | null; changeId: string | null; releaseId: string | null }) {
  if (a.requestId) {
    const r = await db.request.findUnique({ where: { id: a.requestId }, select: { number: true, kind: true, subject: true, isDeleted: true } });
    if (!r || r.isDeleted) return null;
    return { ref: await recordRef("request", r), title: r.subject, href: `/requests/${r.number}` };
  }
  const [kind, id] = a.problemId ? (["problem", a.problemId] as const) : a.changeId ? (["change", a.changeId] as const) : a.releaseId ? (["release", a.releaseId] as const) : [null, null];
  if (!kind || !id) return null;
  const row =
    kind === "problem"
      ? await db.problem.findUnique({ where: { id }, select: { number: true, title: true, isDeleted: true } })
      : kind === "change"
        ? await db.change.findUnique({ where: { id }, select: { number: true, title: true, isDeleted: true } })
        : await db.release.findUnique({ where: { id }, select: { number: true, title: true, isDeleted: true } });
  if (!row || row.isDeleted) return null;
  return { ref: await recordRef(kind, row), title: row.title, href: `/${kind}s/${row.number}` };
}

/**
 * Adds an announcement to the record, notes it in the record's history, and emails it to
 * `emailTo` (each address once; a reply does not land anywhere).
 */
export async function addRecordAnnouncement(
  kind: RecordKind,
  record: RecordRow,
  /** bodyHtml: the message's formatting (Phase 169), already cleaned with htmlFor. */
  data: z.output<typeof AnnouncementSchema> & { typeId: string | null; priorityId: string | null; bodyHtml?: string | null },
  actor: { id: string; name: string },
  emailTo: string[],
  shares: AnnouncementShares = { shareAllTechnicians: false, technicianGroupIds: [], userGroupIds: [] },
) {
  return db.$transaction(async (tx) => {
    const a = await tx.announcement.create({ data: { ...data, startsAt: data.startsAt!, [FIELD[kind]]: record.id, createdById: actor.id } });
    await saveShares(tx, a.id, shares);
    await noteInHistory(tx, kind, record.id, actor, "announcement.added", a.title);
    if (emailTo.length) {
      const ref = await recordRef(kind, record);
      // The window in each reader's own format and zone: one mail per group of readers.
      await enqueueEmailFor(
        { to: emailTo, entityType: "Announcement", entityId: a.id },
        (person) => {
          const lines = [a.body, `From ${formatDateTimeFor(person, a.startsAt)}${a.endsAt ? ` until ${formatDateTimeFor(person, a.endsAt)}` : ""}.`, `About ${ref}.`];
          // The message keeps its formatting in the HTML part (cleaned again here).
          const body = a.bodyHtml ? mailReadyHtml(sanitizeRichHtml(a.bodyHtml)) : "";
          return {
            subject: `Announcement: ${a.title.slice(0, 150)}`,
            text: `${a.title}\n\n${lines.join("\n\n")}`,
            html: renderEmailHtml(a.title, body ? [{ html: body }, ...lines.slice(1)] : lines, a.access === "PUBLIC" ? { label: "Open the announcement", url: `${appUrl()}/portal/announcements/${a.id}` } : undefined),
          };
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
    await noteInHistory(tx, kind, recordId, actor, "announcement.deleted", a.title);
  });
}
