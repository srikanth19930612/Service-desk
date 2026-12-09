// Comments on an announcement (with one level of replies) and the people following it.
//
// Technicians see every comment. Requesters see the comments shown to requesters, and their
// own; a reply only when its comment is visible to them too. Comments are plain text.
// Followers hear about new comments and replies, edits, deletions, and edits to the
// announcement itself; each follower is checked against what they may still read, and a
// comment not shown to requesters is never sent to one.
import * as z from "zod";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { announcementVisibleWhere, canSeeAnnouncement, readsAsPortal, type AnnouncementReader, type Audience } from "@/lib/announcements";

export class DiscussionError extends Error {}

export const CommentSchema = z.object({
  body: z.string().trim().min(1, { error: "Write a comment first." }).max(5000),
  showToRequester: z
    .string()
    .optional()
    .transform((v) => v === "on"),
});

/** Who may edit or delete any comment: people who manage announcements (Setup > Announcements). */
export type Moderation = { canModerate: boolean };

const isTech = (reader: AnnouncementReader, where: Audience) => !readsAsPortal(reader, where);

/** The comments the reader may see, oldest first, each with its visible replies. */
export async function commentsFor(announcementId: string, reader: AnnouncementReader, where: Audience) {
  const tech = isTech(reader, where);
  const visible = tech ? {} : { OR: [{ showToRequester: true }, { authorId: reader.id }] };
  const rows = await db.announcementComment.findMany({
    where: { announcementId, parentId: null, ...visible },
    orderBy: { createdAt: "asc" },
    take: 500,
    include: {
      author: { select: { id: true, name: true, userType: true, avatarVersion: true } },
      replies: { where: visible, orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true, userType: true, avatarVersion: true } } } },
    },
  });
  return rows;
}

export const commentCount = (announcementId: string) => db.announcementComment.count({ where: { announcementId } });

/** Follows or stops following (the reader must be able to read it). */
export async function setFollowing(announcementId: string, reader: AnnouncementReader, where: Audience, follow: boolean) {
  if (!(await canSeeAnnouncement(reader, announcementId, where))) throw new DiscussionError("That announcement is not available.");
  if (follow) {
    await db.announcementFollower.upsert({ where: { announcementId_userId: { announcementId, userId: reader.id } }, create: { announcementId, userId: reader.id }, update: {} });
  } else {
    await db.announcementFollower.deleteMany({ where: { announcementId, userId: reader.id } });
  }
}

/**
 * Adds a comment, or a reply when `parentId` is given (a reply to a reply goes under the
 * same comment). Requesters' comments start private to the desk. The author follows it.
 */
export async function addComment(
  announcementId: string,
  reader: AnnouncementReader & { name: string },
  where: Audience,
  input: z.output<typeof CommentSchema>,
  parentId: string | null = null,
) {
  if (!(await canSeeAnnouncement(reader, announcementId, where))) throw new DiscussionError("That announcement is not available.");
  const tech = isTech(reader, where);
  let parent: { id: string; showToRequester: boolean; authorId: string | null } | null = null;
  if (parentId) {
    const p = await db.announcementComment.findFirst({ where: { id: parentId, announcementId }, select: { id: true, parentId: true, showToRequester: true, authorId: true } });
    if (!p) throw new DiscussionError("That comment no longer exists.");
    // Requesters may only answer what they can see.
    if (!tech && !p.showToRequester && p.authorId !== reader.id) throw new DiscussionError("That comment no longer exists.");
    const top = p.parentId ? await db.announcementComment.findUniqueOrThrow({ where: { id: p.parentId }, select: { id: true, showToRequester: true, authorId: true } }) : p;
    parent = { id: top.id, showToRequester: top.showToRequester, authorId: top.authorId };
  }
  const showToRequester = tech ? input.showToRequester : false;
  const comment = await db.$transaction(async (tx) => {
    const c = await tx.announcementComment.create({ data: { announcementId, authorId: reader.id, parentId: parent?.id ?? null, body: input.body, showToRequester } });
    await tx.announcementFollower.upsert({ where: { announcementId_userId: { announcementId, userId: reader.id } }, create: { announcementId, userId: reader.id }, update: {} });
    return c;
  });
  await notifyFollowers(announcementId, reader.id, {
    what: parent ? `${reader.name} replied to a comment` : `${reader.name} commented`,
    text: input.body,
    comment: { shown: showToRequester, authorId: reader.id, parent: parent ? { shown: parent.showToRequester, authorId: parent.authorId } : null },
  });
  return comment;
}

/** The comment when the reader may change it: its author, or someone who manages announcements. */
async function ownComment(id: string, reader: AnnouncementReader, mod: Moderation) {
  const c = await db.announcementComment.findUnique({ where: { id }, include: { parent: { select: { showToRequester: true, authorId: true } } } });
  if (!c || (c.authorId !== reader.id && !mod.canModerate)) throw new DiscussionError("You can only change your own comments.");
  return c;
}

export async function editComment(id: string, reader: AnnouncementReader & { name: string }, where: Audience, mod: Moderation, input: z.output<typeof CommentSchema>) {
  const c = await ownComment(id, reader, mod);
  if (!(await canSeeAnnouncement(reader, c.announcementId, where))) throw new DiscussionError("That announcement is not available.");
  const showToRequester = isTech(reader, where) ? input.showToRequester : c.showToRequester;
  await db.announcementComment.update({ where: { id }, data: { body: input.body, showToRequester, editedAt: new Date() } });
  await notifyFollowers(c.announcementId, reader.id, {
    what: `${reader.name} edited a comment`,
    text: input.body,
    comment: { shown: showToRequester, authorId: c.authorId, parent: c.parent ? { shown: c.parent.showToRequester, authorId: c.parent.authorId } : null },
  });
}

/** Deletes a comment and its replies. */
export async function deleteComment(id: string, reader: AnnouncementReader & { name: string }, mod: Moderation) {
  const c = await ownComment(id, reader, mod);
  await db.announcementComment.delete({ where: { id } });
  await notifyFollowers(c.announcementId, reader.id, {
    what: `${reader.name} deleted a comment`,
    text: null,
    comment: { shown: c.showToRequester, authorId: c.authorId, parent: c.parent ? { shown: c.parent.showToRequester, authorId: c.parent.authorId } : null },
  });
}

/** The lock: shows a comment to requesters, or keeps it to the desk (technicians only). */
export async function setCommentShown(id: string, reader: AnnouncementReader, where: Audience, mod: Moderation, show: boolean) {
  if (!isTech(reader, where)) throw new DiscussionError("Only technicians can change who sees a comment.");
  const c = await ownComment(id, reader, mod);
  await db.announcementComment.update({ where: { id: c.id }, data: { showToRequester: show } });
}

type Seen = { shown: boolean; authorId: string | null };

/** The commentsFor rule for one requester: the comment, and its parent, shown to requesters or their own. */
const requesterSees = (userId: string, c: Seen & { parent: Seen | null }) => (c.shown || c.authorId === userId) && (!c.parent || c.parent.shown || c.parent.authorId === userId);

/**
 * Emails (and so rings the bell of) every follower but the actor who may still read the
 * announcement and, for news about a comment, that comment.
 */
export async function notifyFollowers(announcementId: string, actorId: string | null, news: { what: string; text: string | null; comment?: Seen & { parent: Seen | null } }) {
  const a = await db.announcement.findUnique({
    where: { id: announcementId },
    select: { title: true, followers: { where: actorId ? { userId: { not: actorId } } : {}, select: { user: { select: { id: true, email: true, isActive: true, userType: true } } } } },
  });
  if (!a) return 0;
  let sent = 0;
  for (const { user } of a.followers) {
    if (!user.isActive || !user.email) continue;
    const tech = user.userType === "TECHNICIAN";
    if (!tech && news.comment && !requesterSees(user.id, news.comment)) continue;
    const reader = { id: user.id, userType: user.userType };
    const where: Audience = tech ? "console" : "portal";
    if (!(await db.announcement.count({ where: { AND: [{ id: announcementId }, announcementVisibleWhere(reader, where)] } }))) continue;
    const url = `${appUrl()}${tech ? "/announcements" : "/portal/announcements"}/${announcementId}`;
    const lines = [`${news.what} on "${a.title}".`, ...(news.text ? [news.text] : [])];
    await enqueueEmail({
      to: [user.email],
      subject: `Announcement: ${a.title.slice(0, 120)}`,
      text: `${lines.join("\n\n")}\n\n${url}`,
      html: renderEmailHtml(a.title, lines, { label: "Open the announcement", url }),
      entityType: "Announcement",
      entityId: announcementId,
    });
    sent++;
  }
  return sent;
}
