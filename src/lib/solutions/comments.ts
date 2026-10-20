// Comments on a solution (its Comments tab, and the article page in the portal), with one
// level of replies.
//
// Technicians comment on the solutions they may see (shared groups included) and see every
// comment; "Private comments" are those not shown to requesters. Requesters comment on the
// published public articles they may read, unless Setup turns requester comments off, and see
// the comments shown to requesters plus their own (a reply only when its comment is visible
// too). Comments are plain text. The author of the solution hears of new comments.
import * as z from "zod";
import type { CurrentUser } from "@/lib/auth/user-context";
import { scopeFor } from "@/lib/permissions";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { requesterMaySeeSolution } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { sharedWith, solutionRef } from "./service";

export class SolutionCommentError extends Error {}

/** The session module's can(), without its server-only import (so tests can load this). */
const can = (user: CurrentUser, module: string, action: string) => scopeFor(user.grants, module, action) !== null;

export const SolutionCommentSchema = z.object({
  body: z.string().trim().min(1, { error: "Write a comment first." }).max(5000),
  showToRequester: z
    .string()
    .optional()
    .transform((v) => v === "on"),
});

export type CommentWhere = "console" | "portal";
export type CommentView = "all" | "private";

const isTech = (user: CurrentUser, where: CommentWhere) => where === "console" && user.userType === "TECHNICIAN";

/** People who may edit or delete anyone's comments on solutions: solution approvers. */
export const moderatesSolutionComments = (user: CurrentUser) => user.userType === "TECHNICIAN" && can(user, "solutions", "approve");

/** The solution when the person may read it where they are (and so comment on it). */
async function readable(user: CurrentUser, solutionId: string, where: CommentWhere) {
  const s = await db.solution.findUnique({
    where: { id: solutionId },
    select: { id: true, number: true, title: true, status: true, isPublic: true, isDeleted: true, expiresAt: true, userGroupIds: true, sharedGroupIds: true, authorId: true, author: { select: { email: true, isActive: true } } },
  });
  if (!s) return null;
  if (isTech(user, where)) {
    if (s.isDeleted || !can(user, "solutions", "view")) return null;
    return sharedWith(s, { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") }) ? s : null;
  }
  return (await requesterMaySeeSolution(user.id, s)) ? s : null;
}

export async function solutionCommentsFor(solutionId: string, user: CurrentUser, where: CommentWhere, view: CommentView = "all") {
  const tech = isTech(user, where);
  const visible = tech ? (view === "private" ? { showToRequester: false } : {}) : { OR: [{ showToRequester: true }, { authorId: user.id }] };
  return db.solutionComment.findMany({
    where: { solutionId, parentId: null, ...visible },
    orderBy: { createdAt: "asc" },
    take: 500,
    include: {
      author: { select: { id: true, name: true } },
      replies: { where: tech ? {} : visible, orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true } } } },
    },
  });
}

/** Comment counts for a page of solutions, in one query. */
export async function solutionCommentCounts(solutionIds: string[]) {
  if (!solutionIds.length) return new Map<string, number>();
  const rows = await db.solutionComment.groupBy({ by: ["solutionId"], where: { solutionId: { in: solutionIds } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.solutionId, r._count._all]));
}

/** Requesters may add or edit comments only when Setup allows it. */
async function requesterMayWrite(user: CurrentUser, where: CommentWhere) {
  if (isTech(user, where)) return true;
  return (await getSetting("solutions")).requesterComments;
}

export async function addSolutionComment(solutionId: string, user: CurrentUser, where: CommentWhere, input: z.output<typeof SolutionCommentSchema>, parentId: string | null = null) {
  const s = await readable(user, solutionId, where);
  if (!s) throw new SolutionCommentError("That solution is not available.");
  if (!(await requesterMayWrite(user, where))) throw new SolutionCommentError("Comments from requesters are switched off.");
  const tech = isTech(user, where);
  let parent: string | null = null;
  if (parentId) {
    const p = await db.solutionComment.findFirst({ where: { id: parentId, solutionId }, select: { id: true, parentId: true, showToRequester: true, authorId: true } });
    if (!p || (!tech && !p.showToRequester && p.authorId !== user.id)) throw new SolutionCommentError("That comment no longer exists.");
    // A reply to a reply joins the same comment.
    parent = p.parentId ?? p.id;
  }
  const comment = await db.solutionComment.create({ data: { solutionId, authorId: user.id, parentId: parent, body: input.body, showToRequester: tech ? input.showToRequester : false } });
  // The solution's author hears of comments from others.
  if (s.authorId && s.authorId !== user.id && s.author?.isActive && s.author.email) {
    const ref = solutionRef(s.number, (await getSetting("solutions")).prefix);
    await enqueueEmail({
      to: [s.author.email],
      subject: `Comment on ${ref} ${s.title}`.slice(0, 250),
      text: `${user.name} ${parent ? "replied to a comment" : "commented"} on ${ref} "${s.title}":\n\n${input.body}\n\n${appUrl()}/solutions/${s.number}`,
      entityType: "Solution",
      entityId: s.id,
    });
  }
  return comment;
}

/** The comment when the person may change it: its author, or a solution approver in the console. */
async function changeable(id: string, user: CurrentUser, where: CommentWhere) {
  const c = await db.solutionComment.findUnique({ where: { id } });
  if (!c) throw new SolutionCommentError("That comment no longer exists.");
  const mine = c.authorId === user.id;
  if (!mine && !(isTech(user, where) && moderatesSolutionComments(user))) throw new SolutionCommentError("You can only change your own comments.");
  if (!(await readable(user, c.solutionId, where))) throw new SolutionCommentError("That solution is not available.");
  if (!(await requesterMayWrite(user, where))) throw new SolutionCommentError("Comments from requesters are switched off.");
  return c;
}

export async function editSolutionComment(id: string, user: CurrentUser, where: CommentWhere, input: z.output<typeof SolutionCommentSchema>) {
  const c = await changeable(id, user, where);
  await db.solutionComment.update({ where: { id }, data: { body: input.body, showToRequester: isTech(user, where) ? input.showToRequester : c.showToRequester, editedAt: new Date() } });
}

/** Deletes a comment and its replies. */
export async function deleteSolutionComment(id: string, user: CurrentUser, where: CommentWhere) {
  await changeable(id, user, where);
  await db.solutionComment.delete({ where: { id } });
}

/** The lock: technicians show a comment to requesters, or keep it to the desk. */
export async function setSolutionCommentShown(id: string, user: CurrentUser, where: CommentWhere, show: boolean) {
  if (!isTech(user, where)) throw new SolutionCommentError("Only technicians can change who sees a comment.");
  const c = await changeable(id, user, where);
  await db.solutionComment.update({ where: { id: c.id }, data: { showToRequester: show } });
}
