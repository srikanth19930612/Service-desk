// Knowledge base: create, edit, approve, search and rate solutions.
import { applyRecordFields } from "@/lib/record-fields";
import { DateTime } from "luxon";
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { notifyEvent } from "@/lib/notify-event";
import { getSetting } from "@/lib/settings";
import { removeFiles, type StoredFile } from "@/lib/storage";
import { notifySolutionApproved, notifySolutionChanged } from "./notices";
import { solutionOrderSql, type SolutionSort } from "./list-sort";
import { anyWordQuery } from "./search-query";
import { htmlFor } from "@/lib/rich-text/sanitize";

export type Actor = { id: string | null; name: string; type: "user" | "system" };

export class SolutionError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** "SOL-4": the configured prefix (Setup > Solution configuration) and the number. */
export const solutionRef = (number: number, prefix: string) => `${prefix}${number}`;

/**
 * Editors (solutions.edit) can change any article; authors can always revise their own
 * article until it is published.
 */
export function canEditSolution(
  userId: string,
  hasEditPermission: boolean,
  solution: { authorId: string | null; status: string; isDeleted: boolean },
) {
  if (solution.isDeleted) return false;
  if (hasEditPermission) return true;
  return solution.authorId === userId && solution.status !== "APPROVED";
}

const optionalDate = z
  .union([z.literal(""), z.iso.date()])
  .optional()
  .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null));

export const SolutionInputSchema = z.object({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  content: z.string().trim().min(1, { error: "Write the solution." }).max(100_000),
  /** Phase 169: the editor's formatting of `content`; cleaned and checked against it (htmlFor). Omitted: kept while the text is unchanged. */
  contentHtml: z.string().nullish(),
  keywords: z
    .string()
    .optional()
    .transform((v) => [...new Set((v ?? "").split(",").map((k) => k.trim().toLowerCase()).filter(Boolean))].slice(0, 30)),
  topicId: z
    .string()
    .optional()
    .transform((v) => v || null),
  isPublic: z.boolean().default(false),
  reviewAt: optionalDate,
  expiresAt: optionalDate,
  /** Notes for technicians only; never shown in the portal and not part of the versioned text. */
  internalComments: z
    .string()
    .trim()
    .max(20_000)
    .optional()
    .transform((v) => v || null),
});
export type SolutionInput = z.input<typeof SolutionInputSchema>;

async function audit(tx: Prisma.TransactionClient | typeof db, actor: Actor, action: string, solutionId: string, changes?: object) {
  await tx.auditLog.create({
    data: { actorId: actor.id, actorType: actor.type, action, entityType: "Solution", entityId: solutionId, changes: changes as Prisma.InputJsonValue },
  });
}

/** People who may approve articles: anyone holding solutions.approve. */
async function approverEmails() {
  const users = await db.user.findMany({
    where: { isActive: true, roles: { some: { role: { permissions: { some: { module: "solutions", action: "approve" } } } } } },
    select: { email: true },
  });
  return users.map((u) => u.email);
}

const appUrl = () => process.env.APP_URL ?? "http://localhost:3000";

// Versions ----------------------------------------------------------------------

type Tx = Prisma.TransactionClient;
/** The versioned text of an article; its formatting is part of it (Phase 169). */
type Snapshot = { title: string; content: string; contentHtml?: string | null; keywords: string[]; topicId: string | null; isPublic: boolean };
const snapshotOf = (s: Snapshot): Snapshot => ({ title: s.title, content: s.content, contentHtml: s.contentHtml ?? null, keywords: s.keywords, topicId: s.topicId, isPublic: s.isPublic });
const sameSnapshot = (a: Snapshot, b: Snapshot) => JSON.stringify(snapshotOf(a)) === JSON.stringify(snapshotOf(b));

/** Next version number. Locks the solution row so two approvals cannot take the same number. */
async function nextVersion(tx: Tx, solutionId: string) {
  await tx.$queryRaw`SELECT id FROM "Solution" WHERE id = ${solutionId} FOR UPDATE`;
  const last = await tx.solutionRevision.aggregate({ where: { solutionId }, _max: { version: true } });
  return (last._max.version ?? 0) + 1;
}

/** Records a published state of the article as its next numbered version (when versioning is on). */
async function addVersion(tx: Tx, solutionId: string, snap: Snapshot, authorId: string | null, deciderId: string | null, note?: string | null) {
  if (!(await getSetting("solutions", tx)).versioning) return null;
  const version = await nextVersion(tx, solutionId);
  return tx.solutionRevision.create({
    data: { solutionId, version, status: "APPROVED", ...snapshotOf(snap), authorId, decidedById: deciderId, decidedAt: new Date(), note: note ?? null },
  });
}

/**
 * The most recent sent-back proposal, if nothing was published since it was decided. Its author
 * sees the reason and edits from the proposed text instead of retyping it.
 */
export function latestSentBack<R extends { status: string; version: number | null; decidedAt: Date | null; createdAt: Date }>(revisions: R[]): R | null {
  const at = (r: R) => (r.decidedAt ?? r.createdAt).getTime();
  const rejected = revisions.filter((r) => r.status === "REJECTED").sort((a, b) => at(b) - at(a))[0];
  if (!rejected) return null;
  const newerVersion = revisions.some((r) => r.status === "APPROVED" && at(r) > at(rejected));
  return newerVersion ? null : rejected;
}

/** Withdraws a waiting revision because the published text changed underneath it. */
async function supersedePending(tx: Tx, solutionId: string) {
  await tx.solutionRevision.updateMany({
    where: { solutionId, status: "PENDING" },
    data: { status: "WITHDRAWN", decidedAt: new Date(), reviewComment: "Replaced by a newer published edit." },
  });
}

/**
 * Creates an article. `submit` sends it for approval; when approval is not required, or the
 * author may approve, a submitted article is published straight away.
 */
export async function createSolution(
  input: SolutionInput,
  actor: Actor,
  options: { submit?: boolean; canApprove?: boolean; fromRequestId?: string; files?: StoredFile[]; custom?: Record<string, unknown>; sharedGroupIds?: string[]; userGroupIds?: string[] } = {},
) {
  const parsed = SolutionInputSchema.safeParse(input);
  if (!parsed.success) throw new SolutionError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors);
  const cf = await applyRecordFields(db, "SOLUTION", options.custom, {});
  if (cf?.errors) throw new SolutionError("Check the highlighted fields.", cf.errors);
  const settings = await getSetting("solutions");
  const status = !options.submit ? "DRAFT" : !settings.requireApproval || (options.canApprove && settings.approveOwn) ? "APPROVED" : "PENDING_APPROVAL";
  try {
    const solution = await db.$transaction(async (tx) => {
      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
      const reviewAt =
        parsed.data.reviewAt ??
        (settings.reviewMonths ? DateTime.now().plus({ months: settings.reviewMonths }).startOf("day").toJSDate() : null);
      const s = await tx.solution.create({
        data: {
          ...parsed.data,
          contentHtml: htmlFor(parsed.data.content, parsed.data.contentHtml),
          customFields: cf?.values ?? {},
          sharedGroupIds: options.sharedGroupIds ?? [],
          userGroupIds: options.userGroupIds ?? [],
          reviewAt,
          number: Number(nextval),
          status,
          authorId: actor.id,
          contentEditorIds: status === "APPROVED" || !actor.id ? [] : [actor.id],
          ...(status === "APPROVED" ? { approvedById: actor.id, approvedAt: new Date() } : {}),
          attachments: options.files?.length ? { create: options.files.map((f) => ({ ...f, uploadedById: actor.id })) } : undefined,
        },
      });
      if (status === "APPROVED") await addVersion(tx, s.id, s, actor.id, actor.id);
      if (options.fromRequestId) {
        await tx.requestSolution.create({ data: { requestId: options.fromRequestId, solutionId: s.id, relation: "CREATED" } });
      }
      await audit(tx, actor, "solution.created", s.id, { status, fromRequestId: options.fromRequestId ?? null });
      return s;
    });
    if (status === "PENDING_APPROVAL") await notifyApprovers(solution.id, solution.number, solution.title, actor.name);
    await notifySolutionChanged(solution, actor, "created");
    return solution;
  } catch (err) {
    if (options.files?.length) await removeFiles(options.files);
    throw err;
  }
}

/**
 * Edits an article. An unpublished article changes in place. A published article stays live:
 * when approval is required and the editor cannot approve, the edit becomes a pending
 * revision that replaces the published text only once approved. Review and expiry dates are
 * housekeeping, not content, so they apply at once and are not versioned.
 */
export async function updateSolution(
  id: string,
  input: SolutionInput,
  actor: Actor,
  options: { submit?: boolean; canApprove?: boolean; note?: string; custom?: Record<string, unknown>; sharedGroupIds?: string[]; userGroupIds?: string[] } = {},
): Promise<{ number: number; status: string; pendingRevision: boolean }> {
  const parsed = SolutionInputSchema.safeParse(input);
  if (!parsed.success) throw new SolutionError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors);
  const settings = await getSetting("solutions");
  const current = await db.solution.findUniqueOrThrow({ where: { id } });
  if (current.isDeleted) throw new SolutionError("This solution is in the trash.");
  // With "approve own" off, an approver's own edits wait for another approver.
  const direct = !settings.requireApproval || (options.canApprove && settings.approveOwn);
  const { reviewAt, expiresAt, internalComments, contentHtml: postedHtml, ...text } = parsed.data;
  // The formatting goes with the text: as posted, or (a caller that sends none) the stored one while the text is unchanged.
  const content = { ...text, contentHtml: htmlFor(text.content, postedHtml !== undefined ? postedHtml : text.content === current.content ? current.contentHtml : null) };
  // Additional fields, like the review and expiry dates, the internal comments and who may
  // read the article, are housekeeping: they apply at once.
  const cf = await applyRecordFields(db, "SOLUTION", options.custom, current.customFields);
  if (cf?.errors) throw new SolutionError("Check the highlighted fields.", cf.errors);
  const housekeeping = {
    ...(cf ? { customFields: cf.values } : {}),
    ...(options.sharedGroupIds ? { sharedGroupIds: options.sharedGroupIds } : {}),
    ...(options.userGroupIds ? { userGroupIds: options.userGroupIds } : {}),
    internalComments,
  };

  if (current.status === "APPROVED" && !direct) {
    const created = await db
      .$transaction(async (tx) => {
        await tx.solution.update({ where: { id }, data: { reviewAt, expiresAt, ...housekeeping } });
        if (sameSnapshot(current, content)) return null;
        const pending = await tx.solutionRevision.findFirst({ where: { solutionId: id, status: "PENDING" } });
        // The edit form starts from the waiting proposal: saving it unchanged (only the dates or
        // sharing were edited) leaves the proposal, its author and its writers as they are.
        if (pending && sameSnapshot(pending, content)) return null;
        // A proposal that continues the author's own sent-back one (the edit form starts from it)
        // keeps everyone who wrote that one.
        const sentBack = pending ? null : latestSentBack(await tx.solutionRevision.findMany({ where: { solutionId: id, status: { in: ["APPROVED", "REJECTED"] } } }));
        const carried = sentBack && sentBack.authorId === actor.id ? [...sentBack.contentEditorIds, sentBack.authorId] : [];
        const rev = pending
          ? await tx.solutionRevision.update({
              where: { id: pending.id },
              data: { ...content, authorId: actor.id, contentEditorIds: withEditor(pending.contentEditorIds, actor.id), note: options.note ?? pending.note, createdAt: new Date() },
            })
          : await tx.solutionRevision.create({
              data: { solutionId: id, status: "PENDING", ...content, authorId: actor.id, contentEditorIds: withEditor([...new Set(carried.filter((x): x is string => Boolean(x)))], actor.id), note: options.note ?? null },
            });
        await audit(tx, actor, "solution.revision.proposed", id, { revisionId: rev.id });
        return pending ? null : rev;
      })
      .catch((err) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          throw new SolutionError("Someone else has just proposed changes to this article. Reload to see them.");
        }
        throw err;
      });
    if (created) await notifyApprovers(id, current.number, content.title, actor.name, true);
    // Every save of the form counts as a change (the dates and sharing included).
    await notifySolutionChanged({ ...current, title: content.title, reviewAt: reviewAt ?? null, expiresAt: expiresAt ?? null, sharedGroupIds: options.sharedGroupIds ?? current.sharedGroupIds }, actor, created ? "proposed changes to" : "edited");
    const pendingRevision = (await db.solutionRevision.count({ where: { solutionId: id, status: "PENDING" } })) > 0;
    return { number: current.number, status: current.status, pendingRevision };
  }

  let status = current.status;
  if (options.submit || current.status === "APPROVED" || current.status === "REJECTED") {
    status = direct ? "APPROVED" : "PENDING_APPROVAL";
  }
  const s = await db.$transaction(async (tx) => {
    const updated = await tx.solution.update({
      where: { id },
      data: {
        ...parsed.data,
        contentHtml: content.contentHtml,
        ...housekeeping,
        status,
        // Everyone who changes the text before it is published is remembered ("approve own").
        contentEditorIds: status === "APPROVED" ? [] : sameSnapshot(current, content) ? current.contentEditorIds : withEditor(current.contentEditorIds, actor.id),
        ...(status === "APPROVED" && current.status !== "APPROVED" ? { approvedById: actor.id, approvedAt: new Date(), reviewComment: null } : {}),
      },
    });
    if (status === "APPROVED" && (current.status !== "APPROVED" || !sameSnapshot(current, content))) {
      await supersedePending(tx, id);
      await addVersion(tx, id, updated, actor.id, actor.id, options.note);
    }
    await audit(tx, actor, "solution.updated", id, { status });
    return updated;
  });
  if (status === "PENDING_APPROVAL" && current.status !== "PENDING_APPROVAL") await notifyApprovers(s.id, s.number, s.title, actor.name);
  await notifySolutionChanged(s, actor, "edited");
  return { number: s.number, status: s.status, pendingRevision: false };
}

/** The list of people who changed the content, with this one added once. */
const withEditor = (ids: string[], id: string | null) => (id && !ids.includes(id) ? [...ids, id] : ids);

/** Approves or rejects a pending revision of a published article. */
export async function decideRevision(revisionId: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: Actor) {
  const rev = await db.solutionRevision.findUnique({
    where: { id: revisionId },
    include: {
      solution: { select: { id: true, number: true, title: true, isDeleted: true, authorId: true, sharedGroupIds: true, topicId: true, reviewAt: true, expiresAt: true } },
      author: { select: { name: true, email: true } },
    },
  });
  if (!rev || rev.status !== "PENDING") throw new SolutionError("These changes are no longer waiting for review.");
  if ((rev.authorId === actor.id || (actor.id !== null && rev.contentEditorIds.includes(actor.id))) && !(await getSetting("solutions")).approveOwn) {
    throw new SolutionError("Another approver must review changes you helped write.");
  }
  if (rev.solution.isDeleted) throw new SolutionError("This solution is in the trash.");
  if (decision === "REJECTED" && !comment?.trim()) throw new SolutionError("Say why it is rejected.", { comment: ["Say why it is rejected."] });
  const sol = rev.solution;
  await db.$transaction(async (tx) => {
    // Claim the revision first so two reviewers cannot both decide it.
    const claimed = await tx.solutionRevision.updateMany({
      where: { id: revisionId, status: "PENDING" },
      data: { status: decision, decidedById: actor.id, decidedAt: new Date(), reviewComment: comment?.trim() || null },
    });
    if (claimed.count === 0) throw new SolutionError("Someone else has already reviewed these changes.");
    if (decision === "APPROVED") {
      const version = await nextVersion(tx, sol.id);
      await tx.solutionRevision.update({ where: { id: revisionId }, data: { version } });
      await tx.solution.update({ where: { id: sol.id }, data: { ...snapshotOf(rev), approvedById: actor.id, approvedAt: new Date(), reviewComment: null } });
    }
    await audit(tx, actor, decision === "APPROVED" ? "solution.revision.approved" : "solution.revision.rejected", sol.id, { revisionId, comment });
    // The other people who wrote the changes (the proposer has the author's rule).
    if (decision === "APPROVED") await notifySolutionApproved(tx, { ...sol, title: rev.title }, rev.contentEditorIds.filter((x) => x !== rev.authorId), actor);
    if (rev.author) {
      await notifyEvent(
        tx,
        "solution.decided.author",
        {
          "solution.ref": solutionRef(sol.number, (await getSetting("solutions", tx)).prefix),
          "solution.title": rev.title,
          "solution.outcome": decision === "APPROVED" ? "Changes approved" : "Changes need more work",
          "solution.decision": decision === "APPROVED" ? "approved and published" : "sent back",
          "solution.comment": comment ? `Comment: ${comment}` : "",
          "author.name": rev.author.name,
          "actor.name": actor.name,
        },
        [rev.author.email],
        { entityType: "Solution", entityId: sol.id, link: { label: "Open the solution", url: `${appUrl()}/solutions/${sol.number}` } },
      );
    }
  });
}

/** The author (or an approver) takes back proposed changes. */
export async function withdrawRevision(revisionId: string, actor: Actor) {
  const rev = await db.solutionRevision.findUnique({ where: { id: revisionId }, select: { solutionId: true } });
  const done = await db.solutionRevision.updateMany({ where: { id: revisionId, status: "PENDING" }, data: { status: "WITHDRAWN", decidedAt: new Date() } });
  if (!rev || done.count === 0) throw new SolutionError("These changes are no longer waiting for review.");
  await audit(db, actor, "solution.revision.withdrawn", rev.solutionId, { revisionId });
}

/** Brings back the text of an earlier version, through the normal edit path. */
export async function restoreVersion(solutionId: string, version: number, actor: Actor, options: { canApprove?: boolean } = {}) {
  if (!(await getSetting("solutions")).versioning) throw new SolutionError("Solution versioning is switched off.");
  const [old, current] = await Promise.all([
    db.solutionRevision.findUnique({ where: { solutionId_version: { solutionId, version } } }),
    db.solution.findUniqueOrThrow({ where: { id: solutionId } }),
  ]);
  if (!old) throw new SolutionError("That version does not exist.");
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  return updateSolution(
    solutionId,
    { title: old.title, content: old.content, contentHtml: old.contentHtml, keywords: old.keywords.join(", "), topicId: old.topicId ?? "", isPublic: old.isPublic, reviewAt: day(current.reviewAt), expiresAt: day(current.expiresAt) },
    actor,
    { canApprove: options.canApprove, note: `Restored from version ${version}` },
  );
}

export async function decideSolution(id: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: Actor) {
  const current = await db.solution.findUniqueOrThrow({ where: { id }, include: { author: { select: { email: true, name: true } } } });
  if (current.status !== "PENDING_APPROVAL") throw new SolutionError("This solution is not waiting for approval.");
  if ((current.authorId === actor.id || (actor.id !== null && current.contentEditorIds.includes(actor.id))) && !(await getSetting("solutions")).approveOwn) {
    throw new SolutionError("Another approver must approve a solution you helped write.");
  }
  if (decision === "REJECTED" && !comment?.trim()) throw new SolutionError("Say why it is rejected.", { comment: ["Say why it is rejected."] });
  await db.$transaction(async (tx) => {
    const claimed = await tx.solution.updateMany({
      where: { id, status: "PENDING_APPROVAL" },
      data: {
        status: decision,
        reviewComment: comment?.trim() || null,
        ...(decision === "APPROVED" ? { approvedById: actor.id, approvedAt: new Date(), contentEditorIds: [] } : {}),
      },
    });
    if (claimed.count === 0) throw new SolutionError("Someone else has already reviewed this solution.");
    if (decision === "APPROVED") await addVersion(tx, id, current, current.authorId, actor.id);
    await audit(tx, actor, decision === "APPROVED" ? "solution.approved" : "solution.rejected", id, { comment });
    if (decision === "APPROVED") await notifySolutionApproved(tx, current, current.contentEditorIds.filter((x) => x !== current.authorId), actor);
    if (current.author) {
      await notifyEvent(
        tx,
        "solution.decided.author",
        {
          "solution.ref": solutionRef(current.number, (await getSetting("solutions", tx)).prefix),
          "solution.title": current.title,
          "solution.outcome": decision === "APPROVED" ? "Solution approved" : "Solution needs changes",
          "solution.decision": decision === "APPROVED" ? "approved and published" : "sent back",
          "solution.comment": comment ? `Comment: ${comment}` : "",
          "author.name": current.author.name,
          "actor.name": actor.name,
        },
        [current.author.email],
        { entityType: "Solution", entityId: id, link: { label: "Open the solution", url: `${appUrl()}/solutions/${current.number}` } },
      );
    }
  });
}

async function notifyApprovers(solutionId: string, number: number, title: string, authorName: string, revision = false) {
  const to = await approverEmails();
  if (!to.length) return;
  await notifyEvent(
    db,
    "solution.pending.approvers",
    {
      "solution.ref": solutionRef(number, (await getSetting("solutions")).prefix),
      "solution.title": title,
      "author.name": authorName,
      "solution.kind": revision ? "changes to a published solution (the published text stays live until they are approved)" : "a new solution",
    },
    to,
    { entityType: "Solution", entityId: solutionId, link: { label: "Review it", url: `${appUrl()}/solutions/${number}` } },
  );
}

/**
 * Shares the article with these technician groups (none: every technician), at once, as the
 * reference's Share on the solution list (Phase 144). Unknown groups are left out.
 */
export async function shareSolution(id: string, groupIds: string[], actor: Actor) {
  const groups = groupIds.length ? await db.technicianGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true } }) : [];
  const current = await db.solution.findUniqueOrThrow({ where: { id }, select: { isDeleted: true } });
  if (current.isDeleted) throw new SolutionError("This solution is in the trash.");
  await db.$transaction(async (tx) => {
    await tx.solution.update({ where: { id }, data: { sharedGroupIds: groups.map((g) => g.id) } });
    await audit(tx, actor, "solution.shared", id, { detail: `Shared with ${groups.length ? groups.map((g) => g.name).join(", ") : "all technicians"}` });
  });
}

/**
 * Moves the article to another topic (or none), at once, as the reference's Move: the topic files
 * the article and is not part of an approval. A proposal waiting for approval moves with it.
 */
export async function moveSolution(id: string, topicId: string | null, actor: Actor) {
  const topic = topicId ? await db.solutionTopic.findUnique({ where: { id: topicId }, select: { id: true, name: true } }) : null;
  if (topicId && !topic) throw new SolutionError("That topic no longer exists.", { topicId: ["Choose a topic."] });
  const current = await db.solution.findUniqueOrThrow({ where: { id }, select: { isDeleted: true, topicId: true } });
  if (current.isDeleted) throw new SolutionError("This solution is in the trash.");
  if (current.topicId === (topic?.id ?? null)) return;
  await db.$transaction(async (tx) => {
    await tx.solution.update({ where: { id }, data: { topicId: topic?.id ?? null } });
    await tx.solutionRevision.updateMany({ where: { solutionId: id, status: "PENDING" }, data: { topicId: topic?.id ?? null } });
    await audit(tx, actor, "solution.moved", id, { detail: topic ? `Moved to ${topic.name}` : "Taken out of its topic" });
  });
}

export async function trashSolution(id: string, actor: Actor) {
  await db.solution.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(db, actor, "solution.trashed", id);
}

export async function restoreSolution(id: string, actor: Actor) {
  await db.solution.update({ where: { id }, data: { isDeleted: false, deletedAt: null } });
  await audit(db, actor, "solution.restored", id);
}

export async function recordView(id: string) {
  await db.solution.update({ where: { id }, data: { views: { increment: 1 } } });
}

/** One vote per person; changing a vote moves it. Counts are recomputed from the votes and returned. */
export async function rateSolution(id: string, userId: string, helpful: boolean) {
  return db.$transaction(async (tx) => {
    await tx.solutionFeedback.upsert({
      where: { solutionId_userId: { solutionId: id, userId } },
      update: { helpful },
      create: { solutionId: id, userId, helpful },
    });
    const yes = await tx.solutionFeedback.count({ where: { solutionId: id, helpful: true } });
    const no = await tx.solutionFeedback.count({ where: { solutionId: id, helpful: false } });
    await tx.solution.update({ where: { id }, data: { helpfulCount: yes, unhelpfulCount: no } });
    return { yes, no };
  });
}

/** Records that a request was resolved with a solution. */
export async function linkSolutionToRequest(requestId: string, solutionId: string) {
  await db.requestSolution.upsert({
    where: { requestId_solutionId: { requestId, solutionId } },
    update: {},
    create: { requestId, solutionId, relation: "APPLIED" },
  });
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export type SearchOptions = {
  q?: string;
  /** Portal: only approved, public, unexpired articles. */
  publicOnly?: boolean;
  status?: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  /** New articles waiting for approval and published articles with proposed changes. */
  awaitingReview?: boolean;
  topicIds?: string[];
  /** Phase 339: only articles filed under no topic. */
  noTopic?: boolean;
  authorId?: string;
  deleted?: boolean;
  /** "review" = review date passed; "expired" = expiry date passed. */
  due?: "review" | "expired";
  limit?: number;
  offset?: number;
  /** Phase 339: most read first (the portal's Popular solutions); a search still ranks by relevance. */
  order?: "popular";
  /**
   * Phase 408: a column picked in the console list's Table settings (list-sort.ts). It goes before
   * `order` and before a search's relevance; without it both stay as they were.
   */
  sort?: SolutionSort;
  /** A technician: articles shared with other groups are left out (unless they wrote it or approve). */
  viewer?: SolutionViewer;
  /** Portal: the requester's user groups; articles limited to other groups are left out. */
  viewerGroupIds?: string[];
};

export type SolutionViewer = { id: string; groupIds: string[]; canApprove: boolean };

/** True when the article is shared with this technician. Pure. */
export function sharedWith(s: { sharedGroupIds: string[]; authorId: string | null }, v: SolutionViewer) {
  return v.canApprove || !s.sharedGroupIds.length || s.authorId === v.id || s.sharedGroupIds.some((g) => v.groupIds.includes(g));
}

/** sharedWith() as a query filter: the articles shared with this technician. Pure. */
export function sharedWithWhere(v: SolutionViewer): Prisma.SolutionWhereInput {
  if (v.canApprove) return {};
  return { OR: [{ sharedGroupIds: { isEmpty: true } }, { authorId: v.id }, ...(v.groupIds.length ? [{ sharedGroupIds: { hasSome: v.groupIds } }] : [])] };
}

export type SolutionHit = {
  id: string;
  number: number;
  title: string;
  status: string;
  isPublic: boolean;
  topicId: string | null;
  updatedAt: Date;
  views: number;
  helpfulCount: number;
  snippet: string;
  rank: number;
};

/** The WHERE of a solution search, and its word query (empty when there is none). */
function searchWhere(o: SearchOptions): { whereSql: Prisma.Sql; tsq: string | null } {
  const q = (o.q ?? "").trim().slice(0, 200);
  const where: Prisma.Sql[] = [Prisma.sql`s."isDeleted" = ${o.deleted ?? false}`];
  if (o.publicOnly) {
    where.push(Prisma.sql`s.status = 'APPROVED' AND s."isPublic" = true AND (s."expiresAt" IS NULL OR s."expiresAt" > now())`);
    const groups = o.viewerGroupIds?.length ? Prisma.sql`OR s."userGroupIds" && ARRAY[${Prisma.join(o.viewerGroupIds)}]::text[]` : Prisma.empty;
    where.push(Prisma.sql`(cardinality(s."userGroupIds") = 0 ${groups})`);
  }
  if (o.status) where.push(Prisma.sql`s.status = ${o.status}::"SolutionStatus"`);
  if (o.awaitingReview) {
    where.push(Prisma.sql`(s.status = 'PENDING_APPROVAL' OR EXISTS (SELECT 1 FROM "SolutionRevision" r WHERE r."solutionId" = s.id AND r.status = 'PENDING'))`);
  }
  if (o.topicIds?.length) where.push(Prisma.sql`s."topicId" IN (${Prisma.join(o.topicIds)})`);
  if (o.noTopic) where.push(Prisma.sql`s."topicId" IS NULL`);
  if (o.viewer && !o.viewer.canApprove) {
    const groups = o.viewer.groupIds.length ? Prisma.sql`OR s."sharedGroupIds" && ARRAY[${Prisma.join(o.viewer.groupIds)}]::text[]` : Prisma.empty;
    where.push(Prisma.sql`(cardinality(s."sharedGroupIds") = 0 OR s."authorId" = ${o.viewer.id} ${groups})`);
  }
  if (o.authorId) where.push(Prisma.sql`s."authorId" = ${o.authorId}`);
  if (o.due === "review") where.push(Prisma.sql`s."reviewAt" IS NOT NULL AND s."reviewAt" <= now()`);
  if (o.due === "expired") where.push(Prisma.sql`s."expiresAt" IS NOT NULL AND s."expiresAt" <= now()`);
  // Match any meaningful word; ranking puts articles matching more (and title) words first.
  const tsq = anyWordQuery(q);
  if (tsq) where.push(Prisma.sql`s.search @@ to_tsquery('english', ${tsq})`);
  return { whereSql: Prisma.join(where, " AND "), tsq };
}

/**
 * Phase 339: how many articles a search finds under each topic (null: no topic), for the portal's
 * topic tree. The topic filter itself is left out, so every branch shows its own count.
 * Phase 408: the console's topic tree counts with the list's own view, search and viewer, so a
 * count never tells of a solution the list would not show.
 */
export async function countByTopic(o: SearchOptions): Promise<Map<string | null, number>> {
  const { whereSql } = searchWhere({ ...o, topicIds: undefined, noTopic: undefined });
  const rows = await db.$queryRaw<{ topicId: string | null; n: bigint }[]>`SELECT s."topicId", count(*) AS n FROM "Solution" s WHERE ${whereSql} GROUP BY s."topicId"`;
  return new Map(rows.map((r) => [r.topicId, Number(r.n)]));
}

/**
 * Full-text search over title (weight A), keywords (B) and content (C), ranked by relevance.
 * Without a query, newest first.
 */
export async function searchSolutions(o: SearchOptions): Promise<{ hits: SolutionHit[]; total: number }> {
  const { whereSql, tsq } = searchWhere(o);
  const rank = tsq ? Prisma.sql`ts_rank(s.search, to_tsquery('english', ${tsq}))` : Prisma.sql`0`;
  // Phase 408: a picked column is one of list-sort.ts's fixed expressions, never text from a request.
  const picked = o.sort ? solutionOrderSql(o.sort.key, o.sort.dir) : null;
  const order = picked
    ? Prisma.raw(picked)
    : tsq
      ? Prisma.sql`rank DESC, s."updatedAt" DESC`
      : o.order === "popular"
        ? Prisma.sql`s.views DESC, s."helpfulCount" DESC, s."updatedAt" DESC`
        : Prisma.sql`s."updatedAt" DESC`;
  const limit = Math.min(Math.max(o.limit ?? 20, 1), 100);

  const [hits, count] = await Promise.all([
    db.$queryRaw<SolutionHit[]>`
      SELECT s.id, s.number, s.title, s.status::text AS status, s."isPublic", s."topicId", s."updatedAt",
             s.views, s."helpfulCount", left(s.content, 240) AS snippet, ${rank}::float AS rank
      FROM "Solution" s
      WHERE ${whereSql}
      ORDER BY ${order}
      LIMIT ${limit} OFFSET ${Math.max(o.offset ?? 0, 0)}`,
    db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "Solution" s WHERE ${whereSql}`,
  ]);
  return { hits, total: Number(count[0]?.n ?? 0) };
}

export type SolutionListDetail = { id: string; authorId: string | null; author: { name: string } | null; sharedGroupIds: string[]; reviewAt: Date | null; createdAt: Date };

/**
 * Phase 408: what the console list shows of a page of solutions beyond the search's own columns
 * (who wrote it, who it is shared with, its review date), by id. Only solutions shared with this
 * technician come back, whatever ids are asked for.
 */
export async function solutionListDetails(ids: string[], viewer: SolutionViewer): Promise<Map<string, SolutionListDetail>> {
  if (!ids.length) return new Map();
  const rows = await db.solution.findMany({
    where: { AND: [{ id: { in: ids } }, sharedWithWhere(viewer)] },
    select: { id: true, authorId: true, author: { select: { name: true } }, sharedGroupIds: true, reviewAt: true, createdAt: true },
  });
  return new Map(rows.map((r) => [r.id, r]));
}

/** True when a requester may read the article in the portal (one limited to user groups needs a matching group). */
export function isPortalVisible(s: { status: string; isPublic: boolean; isDeleted: boolean; expiresAt: Date | null; userGroupIds?: string[] }, viewerGroupIds: string[] = []) {
  if (!(s.status === "APPROVED" && s.isPublic && !s.isDeleted && (!s.expiresAt || s.expiresAt > new Date()))) return false;
  return !s.userGroupIds?.length || s.userGroupIds.some((g) => viewerGroupIds.includes(g));
}

// Numbering ---------------------------------------------------------------------

/** The number the next new solution gets (from solution_number_seq). */
export async function nextSolutionNumber() {
  const [row] = await db.$queryRaw<{ last_value: bigint; is_called: boolean }[]>`SELECT last_value, is_called FROM solution_number_seq`;
  return Number(row.is_called ? row.last_value + BigInt(1) : row.last_value);
}

/**
 * "Starting solution ID": new solutions are numbered from `start` on. The sequence only moves
 * forward, never below a number already given out. Returns the next number now.
 */
export async function setSolutionStart(start: number) {
  const [next, max] = await Promise.all([nextSolutionNumber(), db.solution.aggregate({ _max: { number: true } })]);
  const target = Math.max(start, next, (max._max.number ?? 0) + 1);
  if (target > next) await db.$queryRaw`SELECT setval('solution_number_seq', ${target}::bigint, false)`;
  return target;
}
