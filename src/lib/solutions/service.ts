// Knowledge base: create, edit, approve, search and rate solutions.
import { applyRecordFields } from "@/lib/record-fields";
import { DateTime } from "luxon";
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { removeFiles, type StoredFile } from "@/lib/storage";
import { anyWordQuery } from "./search-query";

export type Actor = { id: string | null; name: string; type: "user" | "system" };

export class SolutionError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const solutionRef = (number: number) => `SOL-${number}`;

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
type Snapshot = { title: string; content: string; keywords: string[]; topicId: string | null; isPublic: boolean };
const snapshotOf = (s: Snapshot): Snapshot => ({ title: s.title, content: s.content, keywords: s.keywords, topicId: s.topicId, isPublic: s.isPublic });
const sameSnapshot = (a: Snapshot, b: Snapshot) => JSON.stringify(snapshotOf(a)) === JSON.stringify(snapshotOf(b));

/** Next version number. Locks the solution row so two approvals cannot take the same number. */
async function nextVersion(tx: Tx, solutionId: string) {
  await tx.$queryRaw`SELECT id FROM "Solution" WHERE id = ${solutionId} FOR UPDATE`;
  const last = await tx.solutionRevision.aggregate({ where: { solutionId }, _max: { version: true } });
  return (last._max.version ?? 0) + 1;
}

/** Records a published state of the article as its next numbered version. */
async function addVersion(tx: Tx, solutionId: string, snap: Snapshot, authorId: string | null, deciderId: string | null, note?: string | null) {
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
  const status = !options.submit ? "DRAFT" : !settings.requireApproval || options.canApprove ? "APPROVED" : "PENDING_APPROVAL";
  try {
    const solution = await db.$transaction(async (tx) => {
      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
      const reviewAt =
        parsed.data.reviewAt ??
        (settings.reviewMonths ? DateTime.now().plus({ months: settings.reviewMonths }).startOf("day").toJSDate() : null);
      const s = await tx.solution.create({
        data: {
          ...parsed.data,
          customFields: cf?.values ?? {},
          sharedGroupIds: options.sharedGroupIds ?? [],
          userGroupIds: options.userGroupIds ?? [],
          reviewAt,
          number: Number(nextval),
          status,
          authorId: actor.id,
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
  const direct = !settings.requireApproval || options.canApprove;
  const { reviewAt, expiresAt, internalComments, ...content } = parsed.data;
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
        const rev = pending
          ? await tx.solutionRevision.update({ where: { id: pending.id }, data: { ...content, authorId: actor.id, note: options.note ?? pending.note, createdAt: new Date() } })
          : await tx.solutionRevision.create({ data: { solutionId: id, status: "PENDING", ...content, authorId: actor.id, note: options.note ?? null } });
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
        ...housekeeping,
        status,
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
  return { number: s.number, status: s.status, pendingRevision: false };
}

/** Approves or rejects a pending revision of a published article. */
export async function decideRevision(revisionId: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: Actor) {
  const rev = await db.solutionRevision.findUnique({
    where: { id: revisionId },
    include: { solution: { select: { id: true, number: true, isDeleted: true } }, author: { select: { email: true } } },
  });
  if (!rev || rev.status !== "PENDING") throw new SolutionError("These changes are no longer waiting for review.");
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
    if (rev.author) {
      const verb = decision === "APPROVED" ? "approved and published" : "sent back";
      const lines = [`Your changes to ${solutionRef(sol.number)} "${rev.title}" were ${verb} by ${actor.name}.`, ...(comment ? [`Comment: ${comment}`] : [])];
      await enqueueEmail(
        {
          to: [rev.author.email],
          subject: `[${solutionRef(sol.number)}] Changes ${decision === "APPROVED" ? "approved" : "need more work"}`,
          text: `${lines.join("\n\n")}\n\n${appUrl()}/solutions/${sol.number}`,
          html: renderEmailHtml("Solution review", lines, { label: "Open the solution", url: `${appUrl()}/solutions/${sol.number}` }),
          entityType: "Solution",
          entityId: sol.id,
        },
        tx,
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
  const [old, current] = await Promise.all([
    db.solutionRevision.findUnique({ where: { solutionId_version: { solutionId, version } } }),
    db.solution.findUniqueOrThrow({ where: { id: solutionId } }),
  ]);
  if (!old) throw new SolutionError("That version does not exist.");
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  return updateSolution(
    solutionId,
    { title: old.title, content: old.content, keywords: old.keywords.join(", "), topicId: old.topicId ?? "", isPublic: old.isPublic, reviewAt: day(current.reviewAt), expiresAt: day(current.expiresAt) },
    actor,
    { canApprove: options.canApprove, note: `Restored from version ${version}` },
  );
}

export async function decideSolution(id: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: Actor) {
  const current = await db.solution.findUniqueOrThrow({ where: { id }, include: { author: { select: { email: true, name: true } } } });
  if (current.status !== "PENDING_APPROVAL") throw new SolutionError("This solution is not waiting for approval.");
  if (decision === "REJECTED" && !comment?.trim()) throw new SolutionError("Say why it is rejected.", { comment: ["Say why it is rejected."] });
  await db.$transaction(async (tx) => {
    const claimed = await tx.solution.updateMany({
      where: { id, status: "PENDING_APPROVAL" },
      data: {
        status: decision,
        reviewComment: comment?.trim() || null,
        ...(decision === "APPROVED" ? { approvedById: actor.id, approvedAt: new Date() } : {}),
      },
    });
    if (claimed.count === 0) throw new SolutionError("Someone else has already reviewed this solution.");
    if (decision === "APPROVED") await addVersion(tx, id, current, current.authorId, actor.id);
    await audit(tx, actor, decision === "APPROVED" ? "solution.approved" : "solution.rejected", id, { comment });
    if (current.author) {
      const verb = decision === "APPROVED" ? "approved and published" : "sent back";
      const lines = [
        `Your solution ${solutionRef(current.number)} "${current.title}" was ${verb} by ${actor.name}.`,
        ...(comment ? [`Comment: ${comment}`] : []),
      ];
      await enqueueEmail(
        {
          to: [current.author.email],
          subject: `[${solutionRef(current.number)}] Solution ${decision === "APPROVED" ? "approved" : "needs changes"}`,
          text: `${lines.join("\n\n")}\n\n${appUrl()}/solutions/${current.number}`,
          html: renderEmailHtml("Solution review", lines, { label: "Open the solution", url: `${appUrl()}/solutions/${current.number}` }),
          entityType: "Solution",
          entityId: id,
        },
        tx,
      );
    }
  });
}

async function notifyApprovers(solutionId: string, number: number, title: string, authorName: string, revision = false) {
  const to = await approverEmails();
  if (!to.length) return;
  const lines = [
    revision
      ? `${authorName} proposed changes to the published solution ${solutionRef(number)} "${title}". The published text stays live until the changes are approved.`
      : `${authorName} submitted ${solutionRef(number)} "${title}" for approval.`,
  ];
  await enqueueEmail({
    to,
    subject: `[${solutionRef(number)}] Solution waiting for approval`,
    text: `${lines[0]}\n\n${appUrl()}/solutions/${number}`,
    html: renderEmailHtml("Solution waiting for approval", lines, { label: "Review it", url: `${appUrl()}/solutions/${number}` }),
    entityType: "Solution",
    entityId: solutionId,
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

/** One vote per person; changing a vote moves it. Counts are recomputed from the votes. */
export async function rateSolution(id: string, userId: string, helpful: boolean) {
  await db.$transaction(async (tx) => {
    await tx.solutionFeedback.upsert({
      where: { solutionId_userId: { solutionId: id, userId } },
      update: { helpful },
      create: { solutionId: id, userId, helpful },
    });
    const yes = await tx.solutionFeedback.count({ where: { solutionId: id, helpful: true } });
    const no = await tx.solutionFeedback.count({ where: { solutionId: id, helpful: false } });
    await tx.solution.update({ where: { id }, data: { helpfulCount: yes, unhelpfulCount: no } });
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
  authorId?: string;
  deleted?: boolean;
  /** "review" = review date passed; "expired" = expiry date passed. */
  due?: "review" | "expired";
  limit?: number;
  offset?: number;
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

/**
 * Full-text search over title (weight A), keywords (B) and content (C), ranked by relevance.
 * Without a query, newest first.
 */
export async function searchSolutions(o: SearchOptions): Promise<{ hits: SolutionHit[]; total: number }> {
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
  const whereSql = Prisma.join(where, " AND ");
  const rank = tsq ? Prisma.sql`ts_rank(s.search, to_tsquery('english', ${tsq}))` : Prisma.sql`0`;
  const order = tsq ? Prisma.sql`rank DESC, s."updatedAt" DESC` : Prisma.sql`s."updatedAt" DESC`;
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

/** True when a requester may read the article in the portal (one limited to user groups needs a matching group). */
export function isPortalVisible(s: { status: string; isPublic: boolean; isDeleted: boolean; expiresAt: Date | null; userGroupIds?: string[] }, viewerGroupIds: string[] = []) {
  if (!(s.status === "APPROVED" && s.isPublic && !s.isDeleted && (!s.expiresAt || s.expiresAt > new Date()))) return false;
  return !s.userGroupIds?.length || s.userGroupIds.some((g) => viewerGroupIds.includes(g));
}
