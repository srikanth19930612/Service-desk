import { purgeAttempts } from "@/lib/auth/throttle";
import { queueScheduledBackup } from "@/lib/backups/service";
import { purgeNotifications } from "@/lib/notifications";
import { db } from "@/lib/db";
import { pollMailbox } from "@/lib/mail/inbound";
import { processInboundEmails } from "@/lib/requests/inbound";
import { sendAcknowledgementReminders, sendLoanDueNotices, sendDepartmentLoanDueNotices } from "@/lib/assets/follow-ups";
import { sendExpiryReminders } from "@/lib/assets/reminders";
import { autoRenewContracts, purgeTrashedContracts, raiseContractRequests, sendContractReminders } from "@/lib/contracts/service";
import { sendServiceContractReminders } from "@/lib/service-contracts/service";
import { runDueAutomations } from "@/lib/automation-manager/engine";
import { runDueMaintenance } from "@/lib/maintenance/service";
import { purgeTrashedMilestones } from "@/lib/projects/milestones";
import { purgeTrashedProjects } from "@/lib/projects/service";
import { purgeTrashedPurchases } from "@/lib/purchases/service";
import { sendDueReminders } from "@/lib/reminders";
import { runDueSchedules } from "@/lib/reports/schedules";
import { archiveClosedRequests } from "@/lib/requests/archive";
import { autoCloseResolved, checkSlaBreaches, sendUnpickedNotices } from "@/lib/requests/jobs";
import { tickTimers } from "@/lib/automation/timers";
import { deliverWebhooks } from "@/lib/automation/webhooks";
import { sendTaskStartReminders } from "@/lib/tasks/reminders";
import { sendTaskEndReminders } from "@/lib/tasks/end-reminders";
import { sendApprovalReminders } from "@/lib/requests/service-extras";
import { sendSolutionDateNotices } from "@/lib/solutions/notices";
import { sendDowntimeNotices } from "@/lib/cmdb/downtimes";
import { sendReviewReminders } from "@/lib/review-reminders";
import { sendOverdueNotices } from "@/lib/purchases/notices";
import { sendPaymentOverdueNotices } from "@/lib/purchases/mails";
import { sendTaskOverdueNotices } from "@/lib/tasks/notices";
import { purgeSystemLog } from "@/lib/system-log";
import { runDueStatusSchedules } from "@/lib/requests/status-schedule";
import { dailyEntraSync } from "@/lib/auth/entra-sync";
import { watchSystem } from "@/lib/monitoring/alerts";
import { deliverAlertPosts } from "@/lib/monitoring/channel";

export type ScheduledJob = {
  name: string;
  /** Cron expression (UTC). */
  cron: string;
  run: () => Promise<unknown>;
  /** A result that counts as a failed run in the job's status, though nothing was thrown. */
  failedOf?: (result: unknown) => string | null;
};

/** The mailbox read when its saved settings cannot be used: it returns, so it is not an error. */
export function mailboxFailure(result: unknown): string | null {
  const skipped = (result as { poll?: { skipped?: unknown } } | null)?.poll?.skipped;
  return typeof skipped === "string" && skipped.startsWith("Incoming server settings cannot be used") ? skipped : null;
}

/** Periodic jobs. Each runs once per tick across all workers (pg-boss schedules). */
export const JOBS: ScheduledJob[] = [
  {
    name: "maintenance.purge-sessions",
    cron: "0 * * * *",
    run: async () => {
      const now = new Date();
      const sessions = await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
      const tokens = await db.passwordResetToken.deleteMany({
        where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] },
      });
      return {
        sessions: sessions.count,
        resetTokens: tokens.count,
        authAttempts: await purgeAttempts(now),
        notifications: await purgeNotifications(now),
        systemLog: await purgeSystemLog(now),
      };
    },
  },
  {
    name: "mail.poll-and-process",
    cron: "* * * * *",
    // Mail already kept becomes requests even when the reading of the mailbox fails: the failure is passed on after.
    run: async () => {
      let poll: Awaited<ReturnType<typeof pollMailbox>> | undefined;
      let failed: { error: unknown } | null = null;
      try {
        poll = await pollMailbox();
      } catch (error) {
        failed = { error };
      }
      const process = await processInboundEmails();
      if (failed) throw failed.error;
      return { poll, process };
    },
    failedOf: mailboxFailure,
  },
  {
    // Phase 396: problems announced to the alert channel (a Teams channel).
    name: "system.alert-posts",
    cron: "* * * * *",
    run: () => deliverAlertPosts(),
  },
  {
    name: "sla.check",
    cron: "* * * * *",
    run: () => checkSlaBreaches(),
  },
  {
    // Requests waiting in a group with no technician: the group's picked technicians hear.
    name: "requests.unpicked",
    cron: "*/5 * * * *",
    run: () => sendUnpickedNotices(),
  },
  {
    // Status changes set for later (the Status Scheduler).
    name: "requests.status-schedules",
    cron: "* * * * *",
    run: () => runDueStatusSchedules(),
  },
  {
    name: "requests.auto-close",
    cron: "15 * * * *",
    run: () => autoCloseResolved(),
  },
  {
    name: "requests.archive",
    cron: "30 2 * * *",
    run: () => archiveClosedRequests(),
  },
  {
    name: "reports.scheduled",
    cron: "*/5 * * * *",
    run: () => runDueSchedules(),
  },
  {
    name: "contracts.reminders",
    cron: "0 3 * * *",
    run: () => sendContractReminders(),
  },
  {
    // Phase 423: service contracts with customers: ending soon, and visits coming up (technicians only).
    name: "service-contracts.reminders",
    cron: "5 3 * * *",
    run: () => sendServiceContractReminders(),
  },
  {
    // Phase 513: the Automation manager: what is told at once, and the lists whose time has come.
    name: "automations.run",
    cron: "*/5 * * * *",
    run: () => runDueAutomations(),
  },
  {
    name: "contracts.requests",
    cron: "10 3 * * *",
    run: () => raiseContractRequests(),
  },
  {
    name: "contracts.renewals",
    cron: "20 3 * * *",
    run: () => autoRenewContracts(),
  },
  {
    // Contracts in the trash for more than the days set in Data retention (30 unless changed, Phase 381) go for good, as the reference's trash says.
    name: "contracts.purge-trash",
    cron: "30 3 * * *",
    run: () => purgeTrashedContracts(),
  },
  {
    // Phase 189: projects in the trash for more than the days set in Data retention (30 unless changed, Phase 381) go for good, as the reference's trash says.
    name: "projects.purge-trash",
    cron: "40 3 * * *",
    run: () => purgeTrashedProjects(),
  },
  {
    // Phase 190: a project's milestones in its trash for more than the days set in Data retention (30 unless changed, Phase 381) go for good, with their tasks.
    name: "projects.purge-milestone-trash",
    cron: "45 3 * * *",
    run: () => purgeTrashedMilestones(),
  },
  {
    // Phase 192: purchase orders in the trash for more than the days set in Data retention (30 unless changed, Phase 381) go for good, as the reference's trash says.
    name: "purchases.purge-trash",
    cron: "50 3 * * *",
    run: () => purgeTrashedPurchases(),
  },
  {
    name: "assets.expiry-reminders",
    cron: "15 3 * * *",
    run: () => sendExpiryReminders(),
  },
  {
    name: "assets.loan-due",
    cron: "50 * * * *",
    run: () => sendLoanDueNotices(),
  },
  {
    // Loans to departments: their head and the technicians picked on the department rule.
    name: "assets.department-loan-due",
    cron: "10 * * * *",
    run: () => sendDepartmentLoanDueNotices(),
  },
  {
    name: "assets.acknowledgement-reminders",
    cron: "55 * * * *",
    run: () => sendAcknowledgementReminders(),
  },
  {
    name: "tasks.overdue",
    cron: "20 * * * *",
    run: () => sendTaskOverdueNotices(),
  },
  {
    name: "purchases.overdue",
    cron: "35 3 * * *",
    run: () => sendOverdueNotices(),
  },
  {
    // Invoices past their due date and not paid: their order's owner hears once per due date.
    name: "purchases.payment-overdue",
    cron: "40 3 * * *",
    run: () => sendPaymentOverdueNotices(),
  },
  {
    name: "cmdb.downtime-notices",
    cron: "*/15 * * * *",
    run: () => sendDowntimeNotices(),
  },
  {
    name: "solutions.date-notices",
    cron: "40 * * * *",
    run: () => sendSolutionDateNotices(),
  },
  {
    // Phase 270: a change's or a release's Next review on coming up or come.
    name: "reviews.reminders",
    cron: "*/15 * * * *",
    run: () => sendReviewReminders(),
  },
  {
    name: "maintenance.run",
    cron: "*/5 * * * *",
    run: () => runDueMaintenance(),
  },
  {
    name: "reminders.send",
    cron: "* * * * *",
    run: () => sendDueReminders(),
  },
  {
    // Phase 251: the reminder time is a quarter hour (H:00, :15, :30 or :45), checked in each slot.
    name: "approvals.reminders",
    cron: "*/15 * * * *",
    run: () => sendApprovalReminders(),
  },
  {
    name: "tasks.start-reminders",
    cron: "*/5 * * * *",
    run: () => sendTaskStartReminders(),
  },
  {
    // The reference's Notify Before Schedule End.
    name: "tasks.end-reminders",
    cron: "*/5 * * * *",
    run: () => sendTaskEndReminders(),
  },
  {
    name: "automation.timers",
    cron: "* * * * *",
    run: () => tickTimers(),
  },
  {
    name: "automation.webhooks",
    cron: "* * * * *",
    run: () => deliverWebhooks(),
  },
  {
    // Phase 163: people from Microsoft Entra ID, when Setup turned the nightly sync on.
    name: "users.entra-sync",
    cron: "45 2 * * *",
    run: () => dailyEntraSync(),
  },
  {
    // Phase 166: the checks on Setup > System status; administrators hear of a problem once.
    name: "system.watch",
    cron: "*/5 * * * *",
    run: () => watchSystem(),
  },
  {
    // Phase 366: a backup for each scheduled time set in Setup > Backups, for the server's backup timer to make.
    name: "backups.queue",
    cron: "*/5 * * * *",
    run: () => queueScheduledBackup().then(() => undefined),
  },
];
