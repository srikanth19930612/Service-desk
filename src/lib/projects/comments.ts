// Comments on a project (its Comments tab) and on its milestones, with one level of replies,
// as the reference keeps them. Anyone who sees the project comments on it; a milestone's
// comments go with seeing that milestone. Authors edit and delete their own comments, and
// people who manage the project's members may edit or delete any.
//
// The comment rules of Setup > Notification rules > Project tell the project owner (project
// comments) or the milestone owner (milestone comments) of comments added, edited, deleted,
// replied to and replies edited, never of their own.
import * as z from "zod";
import type { ScopedUser } from "@/lib/requests/scope";
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "./trash";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { projectAccess, projectRef, seesMilestone, type ProjectAccess } from "./service";

export class ProjectCommentError extends Error {}

export const ProjectCommentSchema = z.object({
  body: z.string().trim().min(1, { error: "Write a comment first." }).max(5000),
});

type Commenter = ScopedUser & { name: string };

/** The project (and milestone) when the person may see them, with what they may do. */
async function reach(user: Commenter, projectId: string, milestoneId: string | null) {
  const access = await projectAccess(user, projectId);
  if (!access) return null;
  if (!milestoneId) return { access, milestone: null };
  const milestone = await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId, ...LIVE_MILESTONE }, select: { id: true, title: true, ownerId: true } });
  return milestone && seesMilestone(access, user.id, milestone) ? { access, milestone } : null;
}

/** May edit and delete anyone's comments in the project. */
export const moderatesProjectComments = (access: ProjectAccess) => access.manageMembers;

/** The thread of the project (`milestoneId` null) or of one milestone. Callers check access. */
export function projectCommentsFor(projectId: string, milestoneId: string | null) {
  return db.projectComment.findMany({
    where: { projectId, milestoneId, parentId: null },
    orderBy: { createdAt: "asc" },
    take: 500,
    include: { author: { select: { id: true, name: true, avatarVersion: true } }, replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true, avatarVersion: true } } } } },
  });
}

type CommentEvent = "added" | "edited" | "deleted" | "replied" | "reply.updated";

/** Tells the project's or the milestone's owner, unless they wrote it. */
async function tell(event: CommentEvent, projectId: string, milestone: { id: string; title: string; ownerId: string | null } | null, body: string, actor: Commenter) {
  const p = await db.project.findUniqueOrThrow({ where: { id: projectId }, select: { number: true, title: true, ownerId: true } });
  const ownerId = milestone ? milestone.ownerId : p.ownerId;
  if (!ownerId || ownerId === actor.id) return;
  const owner = await db.user.findUnique({ where: { id: ownerId }, select: { name: true, email: true, isActive: true } });
  if (!owner?.isActive) return;
  const url = milestone ? `${appUrl()}/projects/${projectId}/milestones/${milestone.id}?tab=comments` : `${appUrl()}/projects/${projectId}?tab=comments`;
  await notifyEvent(
    db,
    `project.${milestone ? "milestone." : ""}comment.${event}`,
    { "project.ref": await projectRef(p.number), "project.title": p.title, "milestone.title": milestone?.title ?? "", "comment.body": body, "user.name": owner.name, "actor.name": actor.name },
    [owner.email],
    { entityType: "Project", entityId: projectId, link: { label: milestone ? "Open the milestone" : "Open the project", url } },
  );
}

export async function addProjectComment(user: Commenter, projectId: string, milestoneId: string | null, input: z.output<typeof ProjectCommentSchema>, parentId: string | null = null) {
  const r = await reach(user, projectId, milestoneId);
  if (!r) throw new ProjectCommentError(milestoneId ? "That milestone is not available." : "That project is not available.");
  let parent: string | null = null;
  if (parentId) {
    // The comment replied to must be in the same thread; a reply to a reply joins its comment.
    const p = await db.projectComment.findFirst({ where: { id: parentId, projectId, milestoneId }, select: { id: true, parentId: true } });
    if (!p) throw new ProjectCommentError("That comment no longer exists.");
    parent = p.parentId ?? p.id;
  }
  const comment = await db.projectComment.create({ data: { projectId, milestoneId, authorId: user.id, parentId: parent, body: input.body } });
  await tell(parent ? "replied" : "added", projectId, r.milestone, input.body, user);
  return comment;
}

/** The comment with its thread when the person may change it: its author, or a moderator. */
async function changeable(user: Commenter, id: string) {
  const c = await db.projectComment.findUnique({ where: { id } });
  if (!c) throw new ProjectCommentError("That comment no longer exists.");
  const r = await reach(user, c.projectId, c.milestoneId);
  if (!r) throw new ProjectCommentError("That comment is not available.");
  if (c.authorId !== user.id && !moderatesProjectComments(r.access)) throw new ProjectCommentError("You can only change your own comments.");
  return { c, milestone: r.milestone };
}

export async function editProjectComment(user: Commenter, id: string, input: z.output<typeof ProjectCommentSchema>) {
  const { c, milestone } = await changeable(user, id);
  await db.projectComment.update({ where: { id }, data: { body: input.body, editedAt: new Date() } });
  await tell(c.parentId ? "reply.updated" : "edited", c.projectId, milestone, input.body, user);
}

/** Deletes a comment and its replies. */
export async function deleteProjectComment(user: Commenter, id: string) {
  const { c, milestone } = await changeable(user, id);
  await db.projectComment.delete({ where: { id } });
  await tell("deleted", c.projectId, milestone, c.body, user);
}
