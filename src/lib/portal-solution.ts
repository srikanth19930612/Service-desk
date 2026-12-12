// Phase 355: the article behind a portal address. The portal's solution page and its printable copy
// both read it here, so the two can never let different people in.
import { db } from "@/lib/db";
import { requesterMaySeeSolution } from "@/lib/portal";
import { recordNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { solutionRef } from "@/lib/solutions/service";
import { loadTopicTree } from "@/lib/solutions/topics";

/**
 * The article at `/portal/solutions/<raw>` for this person, or null when there is nothing for them
 * to read there: the knowledge base is closed to the portal, the address is not a number, no such
 * article exists, or it is not published, public, current and meant for one of their groups
 * (requesterMaySeeSolution). Every reason reads the same to the caller, which answers 404.
 */
export async function loadPortalSolution(userId: string, raw: unknown) {
  const kb = await getSetting("solutions");
  if (!kb.portalSearch) return null;
  const number = recordNumber(raw);
  const solution = number ? await db.solution.findUnique({ where: { number }, include: { attachments: true } }) : null;
  if (!solution || !(await requesterMaySeeSolution(userId, solution))) return null;
  const topic = solution.topicId ? (await loadTopicTree()).find((t) => t.id === solution.topicId) : undefined;
  return { solution, reference: solutionRef(solution.number, kb.prefix), topicPath: topic?.path ?? null };
}

/**
 * What the printable copy holds, and all it holds: the article as the portal's solution page shows
 * it to a requester. Nothing of the desk's own (status, visibility, author, approver, review and
 * expiry dates, keywords, internal comments) is carried, so the print page has nothing else to show.
 */
export async function loadPortalSolutionPrint(userId: string, raw: unknown) {
  const found = await loadPortalSolution(userId, raw);
  if (!found) return null;
  const { solution: s } = found;
  return {
    number: s.number,
    reference: found.reference,
    title: s.title,
    topicPath: found.topicPath,
    updatedAt: s.updatedAt,
    content: s.content,
    contentHtml: s.contentHtml,
    fileNames: s.attachments.map((a) => a.fileName),
  };
}
export type PortalSolutionPrint = NonNullable<Awaited<ReturnType<typeof loadPortalSolutionPrint>>>;
