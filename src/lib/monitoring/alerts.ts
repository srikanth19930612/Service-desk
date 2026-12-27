// Phase 166: the system watch. Every 5 minutes the worker runs the checks; a problem seen on two
// runs in a row is announced once to the people who can open Setup > System status, and once more
// when it clears. Each check's state (MonitorState) keeps it to one notice per problem.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { noticeFor } from "@/lib/notifications";
import { logSystem } from "@/lib/system-log";
import { queueAlertPost } from "./channel";
import { STATUS_PATH, type CheckResult } from "./checks";
import { gatherChecks } from "./gather";

type Tx = Prisma.TransactionClient;

/** Runs in a row a problem must be seen before anyone hears: one timeout is not a problem. */
export const RUNS_BEFORE_ALERT = 2;
/** Who hears: the people who can open the status page (Setup > Data), and can sign in to do so. */
export const WATCH_GRANT = { module: "admin.data", action: "manage", scope: "ALL" } as const;

export async function watchRecipients(tx: Tx | typeof db = db) {
  return tx.user.findMany({
    where: { isActive: true, loginEnabled: true, roles: { some: { role: { permissions: { some: WATCH_GRANT } } } } },
    select: { id: true, email: true, name: true },
    orderBy: { name: "asc" },
  });
}

async function announce(tx: Tx, check: CheckResult, kind: "problem" | "resolved") {
  const subject = kind === "problem" ? `Problem: ${check.label}` : `Resolved: ${check.label}`;
  const url = `${appUrl()}${STATUS_PATH}`;
  const lines =
    kind === "problem"
      ? [check.detail, "You hear once about this problem, and once more when it is resolved.", `Setup > System status shows every check: ${url}`]
      : [`${check.label} is back to normal. ${check.detail}`, `Setup > System status shows every check: ${url}`];
  let told = 0;
  // Phase 396: the channel outside the desk too, except about itself.
  if (check.key !== "alertChannel") await queueAlertPost(tx, { kind, title: subject, body: kind === "problem" ? check.detail : lines[0] });
  for (const person of await watchRecipients(tx)) {
    if (check.alert === "bell+mail") {
      // The mail leaves the same notice in the bell (enqueueEmail), whose text is the mail's
      // opening: so the mail starts with the problem, not a greeting.
      const html = renderEmailHtml(subject, lines, { label: "Open System status", url });
      await enqueueEmail({ to: [person.email], subject, text: lines.join("\n\n"), html, entityType: "SystemStatus", entityId: check.key }, tx);
      told++;
    } else if (await noticeFor(tx, person.id, { title: subject, body: check.detail, link: STATUS_PATH, entityType: "SystemStatus", entityId: check.key })) told++;
  }
  return told;
}

export type WatchOutcome = { raised: number; cleared: number };

/**
 * Applies one round of results: counts a problem's runs, announces it on the RUNS_BEFORE_ALERT-th
 * run (once), and announces its end. "unknown" changes nothing. Returns only the announcements,
 * so the job writes a System log line only when something happened.
 */
export async function applyAlerts(results: CheckResult[], now = new Date()): Promise<WatchOutcome> {
  const outcome: WatchOutcome = { raised: 0, cleared: 0 };
  for (const check of results) {
    if (check.state === "unknown") continue;
    const detail = check.detail.slice(0, 1000);
    if (check.state === "problem") {
      const raised = await db.$transaction(async (tx) => {
        const prev = await tx.monitorState.findUnique({ where: { check: check.key } });
        const state = prev?.failing
          ? await tx.monitorState.update({ where: { check: check.key }, data: { runs: { increment: 1 }, detail } })
          : await tx.monitorState.upsert({
              where: { check: check.key },
              create: { check: check.key, failing: true, runs: 1, since: now, alertedAt: null, detail },
              update: { failing: true, runs: 1, since: now, alertedAt: null, detail },
            });
        if (check.alert === "none" || state.runs < RUNS_BEFORE_ALERT || state.alertedAt) return false;
        // Claimed here, so two watches at once still announce it once.
        const claimed = await tx.monitorState.updateMany({ where: { check: check.key, failing: true, alertedAt: null }, data: { alertedAt: now } });
        if (claimed.count !== 1) return false;
        await announce(tx, check, "problem");
        return true;
      });
      if (raised) {
        outcome.raised++;
        await logSystem({ message: `${check.label}: problem announced to administrators.`, module: "Admin", subModule: "System status", action: "Alert", type: "ERROR", probableCause: detail });
      }
    } else {
      const cleared = await db.$transaction(async (tx) => {
        const prev = await tx.monitorState.findUnique({ where: { check: check.key } });
        if (!prev?.failing) return false;
        const done = await tx.monitorState.updateMany({ where: { check: check.key, failing: true }, data: { failing: false, runs: 0, since: null, alertedAt: null, detail } });
        if (done.count !== 1 || !prev.alertedAt || check.alert === "none") return false;
        await announce(tx, check, "resolved");
        return true;
      });
      if (cleared) {
        outcome.cleared++;
        await logSystem({ message: `${check.label}: back to normal.`, module: "Admin", subModule: "System status", action: "Alert" });
      }
    }
  }
  return outcome;
}

/** One round of the system watch: every check, then the announcements. */
export async function watchSystem(now = new Date()): Promise<WatchOutcome> {
  return applyAlerts(await gatherChecks(now), now);
}
