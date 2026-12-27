// The solution rules of Setup > Notification rules > Solution, besides the approval mails in
// ./service: the other writers of an approved solution, technicians picked on a rule when a
// solution is created or edited and when a comment is added or edited, the author of a
// commented solution, and (from the worker) picked technicians and the topic owner as a
// published solution nears or reaches its review or expiry date.
//
// Everyone told must be able to open the solution: an active technician with the Solutions
// view permission who is in one of its shared groups (or approves solutions, or wrote it).
// Nobody hears of their own action.
import type { Prisma } from "@/generated/prisma/client";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { scopeFor } from "@/lib/permissions";
import { NOTIFICATION_EVENTS, pickedFor } from "@/lib/requests/notification-events";
import { getSetting } from "@/lib/settings";

type Tx = Prisma.TransactionClient | typeof db;
type Sol = { id: string; number: number; title: string; authorId: string | null; sharedGroupIds: string[]; topicId: string | null; reviewAt: Date | null; expiresAt: Date | null };
type Who = { id: string | null; name: string };

const day = (d: Date | null) => (d ? dayText(d) : "not set");

/** The rule's row, or null when it is switched off (the default where the rule says so). */
async function ruleOn(tx: Tx, event: string) {
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) throw new Error(`Unknown notification event "${event}".`);
  const row = await tx.notificationTemplate.findUnique({ where: { event }, select: { enabled: true, recipients: true, leadDays: true } });
  return (row ? row.enabled : def.defaultEnabled !== false) ? { def, row } : null;
}

/** Of these people, the ones who may open the solution, with their addresses. */
export async function solutionReaders(s: Pick<Sol, "authorId" | "sharedGroupIds">, ids: (string | null | undefined)[]) {
  const out: { id: string; name: string; email: string }[] = [];
  for (const id of new Set(ids.filter((x): x is string => Boolean(x)))) {
    const u = await loadUserContext(id);
    if (!u || u.userType !== "TECHNICIAN" || !scopeFor(u.grants, "solutions", "view")) continue;
    // The same rule as sharedWith() in ./service.
    const canApprove = scopeFor(u.grants, "solutions", "approve") !== null;
    if (canApprove || !s.sharedGroupIds.length || s.authorId === u.id || s.sharedGroupIds.some((g) => u.groupIds.includes(g))) out.push({ id: u.id, name: u.name, email: u.email });
  }
  return out;
}

async function values(tx: Tx, s: Sol, actor: Who | null) {
  const topic = s.topicId ? await tx.solutionTopic.findUnique({ where: { id: s.topicId }, select: { name: true } }) : null;
  return {
    "solution.ref": `${(await getSetting("solutions", tx)).prefix}${s.number}`,
    "solution.title": s.title,
    "solution.reviewAt": day(s.reviewAt),
    "solution.expiresAt": day(s.expiresAt),
    "topic.name": topic?.name ?? "No topic",
    "actor.name": actor?.name ?? "The system",
  };
}

const link = (s: Sol) => ({ label: "Open the solution", url: `${appUrl()}/solutions/${s.number}` });

/** Sends one rule to these people (those who may open the solution, never the actor). */
async function tell(tx: Tx, event: string, s: Sol, ids: (string | null | undefined)[], actor: Who | null, extra: Record<string, string> = {}) {
  const people = await solutionReaders(s, ids.filter((id) => id !== actor?.id));
  if (!people.length) return false;
  return notifyEvent(tx, event, { ...(await values(tx, s, actor)), ...extra }, people.map((p) => p.email), { entityType: "Solution", entityId: s.id, link: link(s) });
}

/** The technicians picked on a rule, when it is on. */
async function picked(tx: Tx, event: string) {
  const rule = await ruleOn(tx, event);
  return rule ? pickedFor(rule.def, rule.row) : null;
}

/** Created, edited, or changes proposed to a published solution: the technicians picked on the rule. */
export async function notifySolutionChanged(s: Sol, actor: Who, change: "created" | "edited" | "proposed changes to") {
  const ids = await picked(db, "solution.changed.picked");
  if (ids?.length) await tell(db, "solution.changed.picked", s, ids, actor, { "solution.change": change });
}

/** An approver approved it: the other technicians who wrote it (the caller leaves out the one the author's rule tells). */
export async function notifySolutionApproved(tx: Tx, s: Sol, writerIds: string[], actor: Who) {
  if (!writerIds.length || !(await ruleOn(tx, "solution.approved.technicians"))) return;
  await tell(tx, "solution.approved.technicians", s, writerIds, actor);
}

/** A comment added (or edited): the technicians picked on the rule, and the author when it is added. */
export async function notifySolutionComment(s: Sol, actor: Who, action: "added" | "edited", body: string) {
  const ids = await picked(db, "solution.comment.picked");
  if (ids?.length) await tell(db, "solution.comment.picked", s, ids, actor, { "comment.action": action, "comment.body": body });
  if (action === "added" && s.authorId && s.authorId !== actor.id && (await ruleOn(db, "solution.comment.author"))) {
    await tell(db, "solution.comment.author", s, [s.authorId], actor, { "comment.body": body });
  }
}

const DAY = 24 * 60 * 60 * 1000;
const DATED = [
  { event: "solution.review.soon", field: "reviewAt", stamp: "reviewSoonFor", soon: true },
  { event: "solution.review.reached", field: "reviewAt", stamp: "reviewDueFor", soon: false },
  { event: "solution.expiry.soon", field: "expiresAt", stamp: "expirySoonFor", soon: true },
  { event: "solution.expired", field: "expiresAt", stamp: "expiredFor", soon: false },
] as const;

/**
 * The worker's pass over published solutions: a review or expiry date within the rule's days
 * (the "soon" rules; none when the box is empty or 0) or reached. Each notice is stamped with
 * the date it was for, whether or not its rule is on, so switching a rule on later does not
 * send old news, and a new date sends it again.
 */
export async function sendSolutionDateNotices(now = new Date()) {
  const rules = new Map<string, Awaited<ReturnType<typeof ruleOn>>>(await Promise.all(DATED.map(async (k) => [k.event, await ruleOn(db, k.event)] as const)));
  const lead = (event: string) => Math.max(0, rules.get(event)?.row?.leadDays ?? 0);
  const horizon = new Date(now.getTime() + Math.max(lead("solution.review.soon"), lead("solution.expiry.soon")) * DAY);
  // Only solutions with a notice not yet sent for their current dates, so the ones already
  // dealt with never crowd out newer ones.
  const open = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Solution"
    WHERE status = 'APPROVED' AND NOT "isDeleted" AND (
      ("reviewAt" <= ${horizon} AND ("reviewAt" IS DISTINCT FROM "reviewSoonFor" OR "reviewAt" IS DISTINCT FROM "reviewDueFor"))
      OR ("expiresAt" <= ${horizon} AND ("expiresAt" IS DISTINCT FROM "expirySoonFor" OR "expiresAt" IS DISTINCT FROM "expiredFor"))
    )
    ORDER BY number
    LIMIT 2000`;
  const rows = await db.solution.findMany({ where: { id: { in: open.map((r) => r.id) } }, orderBy: { number: "asc" } });
  const owners = new Map((await db.solutionTopic.findMany({ where: { ownerId: { not: null } }, select: { id: true, ownerId: true } })).map((t) => [t.id, t.ownerId]));
  let sent = 0;
  for (const s of rows) {
    const stamps: Record<string, Date> = {};
    for (const k of DATED) {
      const date = s[k.field];
      if (!date || s[k.stamp]?.getTime() === date.getTime()) continue;
      const due = k.soon ? date > now && lead(k.event) > 0 && date.getTime() - now.getTime() <= lead(k.event) * DAY : date <= now;
      if (!due) continue;
      stamps[k.stamp] = date;
      const rule = rules.get(k.event);
      if (rule && (await tell(db, k.event, s, [...pickedFor(rule.def, rule.row), s.topicId ? owners.get(s.topicId) : null], null))) sent++;
    }
    // Plain SQL: stamping is bookkeeping and must not change the solution's "updated" time.
    if (Object.keys(stamps).length) {
      await db.$executeRaw`UPDATE "Solution" SET "reviewSoonFor" = COALESCE(${stamps.reviewSoonFor?.toISOString() ?? null}::timestamp, "reviewSoonFor"), "reviewDueFor" = COALESCE(${stamps.reviewDueFor?.toISOString() ?? null}::timestamp, "reviewDueFor"), "expirySoonFor" = COALESCE(${stamps.expirySoonFor?.toISOString() ?? null}::timestamp, "expirySoonFor"), "expiredFor" = COALESCE(${stamps.expiredFor?.toISOString() ?? null}::timestamp, "expiredFor") WHERE id = ${s.id}`;
    }
  }
  return { checked: rows.length, sent };
}
