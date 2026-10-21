// Asset rules that follow loans and confirmations (Setup > Notification rules > Asset): the
// borrower told of a loan, its return and its extension; and two timed rules the worker runs
// hourly: "loan due back" (N days before or after the due date, to the borrower and the
// technicians picked on the rule, repeated every N days until the loan is returned) and
// "confirmation still waiting" (every N days while a confirmation is pending). Both jobs take
// `now`, so tests can move the clock.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { NOTIFICATION_EVENTS, pickedFor } from "@/lib/requests/notification-events";
import { getSetting } from "@/lib/settings";

type Tx = Prisma.TransactionClient | typeof db;
type Asset = { id: string; tag: string; name: string };
const DAY = 86_400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** The borrower hears of a loan, its return or its extension (not of their own action). */
export async function notifyBorrower(tx: Tx, event: "asset.loan.user" | "asset.loan.returned.user" | "asset.loan.extended.user", asset: Asset, borrowerId: string, dueAt: Date, actor: { id: string | null; name: string }) {
  if (borrowerId === actor.id) return;
  const u = await tx.user.findUnique({ where: { id: borrowerId }, select: { name: true, email: true, isActive: true, userType: true } });
  if (!u?.isActive) return;
  await notifyEvent(
    tx,
    event,
    { "asset.list": `${asset.tag} ${asset.name}`, "loan.due": day(dueAt), "user.name": u.name, "actor.name": actor.name },
    [u.email],
    { entityType: "Asset", entityId: asset.id, link: { label: "Open", url: u.userType === "TECHNICIAN" ? `${appUrl()}/assets/${asset.id}` : `${appUrl()}/portal/assets` } },
  );
}

/** The rule's row when it is on. */
async function ruleOn(event: string) {
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
  const row = await db.notificationTemplate.findUnique({ where: { event } });
  return (row ? row.enabled : def.defaultEnabled !== false) ? { def, row } : null;
}

/**
 * "Loan due back": first at the due date less (or plus) the rule's days, then every
 * `repeatDays` while the loan is open; without a repeat, once. Extending a loan starts over.
 */
export async function sendLoanDueNotices(now = new Date()) {
  const rule = await ruleOn("asset.loan.due");
  if (!rule) return { sent: 0 };
  const offset = (rule.row?.leadDays ?? 0) * DAY * (rule.row?.leadAfter ? 1 : -1);
  const repeat = rule.row?.repeatDays ?? null;
  const picked = await db.user.findMany({ where: { id: { in: pickedFor(rule.def, rule.row) }, isActive: true, userType: "TECHNICIAN" }, select: { email: true } });
  const loans = await db.assetLoan.findMany({
    // Loans whose first notice is due by now.
    where: { returnedAt: null, dueAt: { lte: new Date(now.getTime() - offset) }, asset: { isDeleted: false } },
    include: { asset: { select: { id: true, tag: true, name: true } }, user: { select: { name: true, email: true, isActive: true, userType: true } } },
    orderBy: { dueAt: "asc" },
    take: 1000,
  });
  let sent = 0;
  for (const l of loans) {
    if (l.remindedAt && (!repeat || now.getTime() - l.remindedAt.getTime() < repeat * DAY)) continue;
    // Claim it first, so two workers never send the same notice.
    const claim = await db.assetLoan.updateMany({ where: { id: l.id, remindedAt: l.remindedAt }, data: { remindedAt: now } });
    if (claim.count !== 1) continue;
    // The borrower gets their own copy (a portal link unless they are a technician); the
    // picked technicians share one with the console link.
    const values = { "asset.list": `${l.asset.tag} ${l.asset.name}`, "loan.due": day(l.dueAt), "user.name": l.user.name };
    const consoleLink = { label: "Open the asset", url: `${appUrl()}/assets/${l.asset.id}` };
    if (l.user.isActive) {
      const link = l.user.userType === "TECHNICIAN" ? consoleLink : { label: "Your assets", url: `${appUrl()}/portal/assets` };
      await notifyEvent(db, "asset.loan.due", values, [l.user.email], { entityType: "Asset", entityId: l.asset.id, link });
    }
    const techs = picked.map((p) => p.email).filter((e) => e !== l.user.email);
    await notifyEvent(db, "asset.loan.due", values, techs, { entityType: "Asset", entityId: l.asset.id, link: consoleLink });
    sent++;
  }
  return { sent };
}

/** "Confirmation still waiting": every N days (1 when not set) while it is pending, one mail per person. */
export async function sendAcknowledgementReminders(now = new Date()) {
  const rule = await ruleOn("asset.ack.reminder");
  if (!rule || !(await getSetting("assets")).askAcknowledgement) return { sent: 0 };
  const every = (rule.row?.repeatDays ?? 1) * DAY;
  const pending = await db.assetAcknowledgement.findMany({
    where: { status: "PENDING", requestedAt: { lte: new Date(now.getTime() - every) }, asset: { isDeleted: false } },
    include: { asset: { select: { id: true, tag: true, name: true, userId: true } }, user: { select: { id: true, name: true, email: true, isActive: true } } },
    take: 2000,
  });
  const byUser = new Map<string, typeof pending>();
  for (const a of pending) {
    // Still with that person, and the last reminder long enough ago.
    if (a.asset.userId !== a.userId || !a.user.isActive) continue;
    if (now.getTime() - (a.remindedAt ?? a.requestedAt).getTime() < every) continue;
    byUser.set(a.userId, [...(byUser.get(a.userId) ?? []), a]);
  }
  let sent = 0;
  for (const list of byUser.values()) {
    const u = list[0].user;
    await db.assetAcknowledgement.updateMany({ where: { id: { in: list.map((a) => a.id) } }, data: { remindedAt: now } });
    await notifyEvent(db, "asset.ack.reminder", { "asset.list": list.map((a) => `${a.asset.tag} ${a.asset.name}`).join("\n"), "user.name": u.name }, [u.email], {
      entityType: "Asset",
      entityId: list[0].asset.id,
      link: { label: "Confirm receipt", url: `${appUrl()}/portal/assets` },
    });
    sent++;
  }
  return { sent };
}
