// Knowledge base: create, edit, approve, search and rate solutions.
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

/**
 * Creates an article. `submit` sends it for approval; when approval is not required, or the
 * author may approve, a submitted article is published straight away.
 */
export async function createSolution(
  input: SolutionInput,
  actor: Actor,
  options: { submit?: boolean; canApprove?: boolean; fromRequestId?: string; files?: StoredFile[] } = {},
) {
  const parsed = SolutionInputSchema.safeParse(input);
  if (!parsed.success) throw new SolutionError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors);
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
          reviewAt,
          number: Number(nextval),
          status,
          authorId: actor.id,
          ...(status === "APPROVED" ? { approvedById: actor.id, approvedAt: new Date() } : {}),
          attachments: options.files?.length ? { create: options.files.map((f) => ({ ...f, uploadedById: actor.id })) } : undefined,
        },
      });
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
 * Edits an article. When approval is required and the editor cannot approve, an edited
 * published article goes back to "pending approval" (it stays hidden until approved).
 */
export async function updateSolution(id: string, input: SolutionInput, actor: Actor, options: { submit?: boolean; canApprove?: boolean } = {}) {
  const parsed = SolutionInputSchema.safeParse(input);
  if (!parsed.success) throw new SolutionError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors);
  const settings = await getSetting("solutions");
  const current = await db.solution.findUniqueOrThrow({ where: { id } });
  if (current.isDeleted) throw new SolutionError("This solution is in the trash.");

  let status = current.status;
  if (options.submit || current.status === "APPROVED" || current.status === "REJECTED") {
    status = !settings.requireApproval || options.canApprove ? "APPROVED" : "PENDING_APPROVAL";
  }
  const s = await db.$transaction(async (tx) => {
    const updated = await tx.solution.update({
      where: { id },
      data: {
        ...parsed.data,
        status,
        ...(status === "APPROVED" && current.status !== "APPROVED" ? { approvedById: actor.id, approvedAt: new Date(), reviewComment: null } : {}),
      },
    });
    await audit(tx, actor, "solution.updated", id, { status });
    return updated;
  });
  if (status === "PENDING_APPROVAL" && current.status !== "PENDING_APPROVAL") await notifyApprovers(s.id, s.number, s.title, actor.name);
  return s;
}

export async function decideSolution(id: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: Actor) {
  const current = await db.solution.findUniqueOrThrow({ where: { id }, include: { author: { select: { email: true, name: true } } } });
  if (current.status !== "PENDING_APPROVAL") throw new SolutionError("This solution is not waiting for approval.");
  if (decision === "REJECTED" && !comment?.trim()) throw new SolutionError("Say why it is rejected.", { comment: ["Say why it is rejected."] });
  await db.$transaction(async (tx) => {
    await tx.solution.update({
      where: { id },
      data: {
        status: decision,
        reviewComment: comment?.trim() || null,
        ...(decision === "APPROVED" ? { approvedById: actor.id, approvedAt: new Date() } : {}),
      },
    });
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

async function notifyApprovers(solutionId: string, number: number, title: string, authorName: string) {
  const to = await approverEmails();
  if (!to.length) return;
  const lines = [`${authorName} submitted ${solutionRef(number)} "${title}" for approval.`];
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
  topicIds?: string[];
  authorId?: string;
  deleted?: boolean;
  /** "review" = review date passed; "expired" = expiry date passed. */
  due?: "review" | "expired";
  limit?: number;
  offset?: number;
};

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
  }
  if (o.status) where.push(Prisma.sql`s.status = ${o.status}::"SolutionStatus"`);
  if (o.topicIds?.length) where.push(Prisma.sql`s."topicId" IN (${Prisma.join(o.topicIds)})`);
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

/** True when a requester may read the article in the portal. */
export function isPortalVisible(s: { status: string; isPublic: boolean; isDeleted: boolean; expiresAt: Date | null }) {
  return s.status === "APPROVED" && s.isPublic && !s.isDeleted && (!s.expiresAt || s.expiresAt > new Date());
}
