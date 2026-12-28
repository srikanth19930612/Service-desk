// The System log (Setup > System log), as in the reference: what the system did on its own.
// Scheduled jobs log a line when they changed something and an error, with its probable cause,
// when they fail; mail that cannot be sent after every retry is logged too. Kept 180 days, or
// longer when Setup > Data retention says so (Phase 381); never less, and nobody can delete an
// entry by hand (Phase 414).
import type { Prisma, SystemLogType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { daysBefore, retentionSettings, SYSTEM_LOG_MIN_DAYS } from "@/lib/retention";
import { purgeAppErrors } from "@/lib/monitoring/errors";
import { recordJobRun } from "@/lib/monitoring/heartbeat";
import { RANGES, rangeSpan, type RangeKey } from "@/lib/requests/queries";

export const SYSTEM_LOG_DAYS = SYSTEM_LOG_MIN_DAYS;
export const SYSTEM_LOG_PAGE_SIZE = 50;

export type SystemLogEntry = {
  message: string;
  module: string;
  subModule?: string | null;
  action?: string | null;
  type?: SystemLogType;
  probableCause?: string | null;
  actorId?: string | null;
};

/** Writes an entry. Never throws: a log that cannot be written must not break the job. */
export async function logSystem(entry: SystemLogEntry) {
  try {
    await db.systemLog.create({
      data: {
        message: entry.message.slice(0, 500),
        module: entry.module,
        subModule: entry.subModule ?? null,
        action: entry.action ?? null,
        type: entry.type ?? "INFO",
        probableCause: entry.probableCause?.slice(0, 1000) ?? null,
        actorId: entry.actorId ?? null,
      },
    });
  } catch (err) {
    console.error("[system-log] could not write", err);
  }
}

/** How each scheduled job shows in the log: its module, sub-module and name. */
export const JOB_LABELS: Record<string, { module: string; subModule: string; label: string }> = {
  "maintenance.purge-sessions": { module: "Admin", subModule: "Clean-up", label: "Expired sessions and old notices clean-up" },
  "mail.poll-and-process": { module: "Mail", subModule: "Incoming", label: "Mail fetching" },
  "sla.check": { module: "Requests", subModule: "SLA", label: "SLA violation check" },
  "requests.unpicked": { module: "Requests", subModule: "Notifications", label: "Unpicked requests notice" },
  "requests.auto-close": { module: "Requests", subModule: "Closure", label: "Resolved requests auto close" },
  "requests.status-schedules": { module: "Requests", subModule: "Status", label: "Scheduled status changes" },
  "users.entra-sync": { module: "Admin", subModule: "Users", label: "User sync from Microsoft Entra ID" },
  "system.watch": { module: "Admin", subModule: "System status", label: "System checks" },
  "system.alert-posts": { module: "Admin", subModule: "System status", label: "Alerts to the alert channel" },
  "backups.queue": { module: "Admin", subModule: "Backups", label: "Scheduled backups queued for the server" },
  "requests.archive": { module: "Admin", subModule: "Data archiving", label: "Scheduled data archiving" },
  "reports.scheduled": { module: "Reports", subModule: "Schedules", label: "Scheduled reports" },
  "contracts.reminders": { module: "Contracts", subModule: "Notifications", label: "Contract expiry reminders" },
  "service-contracts.reminders": { module: "Contracts", subModule: "Notifications", label: "Service contract and visit reminders" },
  "automations.run": { module: "Automation", subModule: "Automation manager", label: "Automations" },
  "contracts.requests": { module: "Contracts", subModule: "Requests", label: "Contract renewal requests" },
  "contracts.renewals": { module: "Contracts", subModule: "Renewals", label: "Contract auto renewal" },
  "contracts.purge-trash": { module: "Contracts", subModule: "Trash", label: "Trashed contracts deleted for good" },
  "projects.purge-trash": { module: "Projects", subModule: "Trash", label: "Trashed projects deleted for good" },
  "projects.purge-milestone-trash": { module: "Projects", subModule: "Trash", label: "Trashed milestones deleted for good" },
  "purchases.purge-trash": { module: "Purchases", subModule: "Trash", label: "Trashed purchase orders deleted for good" },
  "assets.expiry-reminders": { module: "Assets", subModule: "Notifications", label: "Warranty and licence expiry reminders" },
  "assets.loan-due": { module: "Assets", subModule: "Loans", label: "Loan due notices" },
  "assets.department-loan-due": { module: "Assets", subModule: "Loans", label: "Department loan due notices" },
  "assets.acknowledgement-reminders": { module: "Assets", subModule: "Acknowledgements", label: "Asset acknowledgement reminders" },
  "tasks.overdue": { module: "Tasks", subModule: "Notifications", label: "Overdue task notices" },
  "purchases.overdue": { module: "Purchases", subModule: "Notifications", label: "Overdue purchase order notices" },
  "purchases.payment-overdue": { module: "Purchases", subModule: "Payments", label: "Overdue payment notices" },
  "cmdb.downtime-notices": { module: "CMDB", subModule: "Downtimes", label: "Downtime notices" },
  "solutions.date-notices": { module: "Solutions", subModule: "Notifications", label: "Solution review and expiry notices" },
  "reviews.reminders": { module: "Changes", subModule: "Reviews", label: "Change and release review reminders" },
  "maintenance.run": { module: "Maintenance", subModule: "Schedules", label: "Preventive maintenance" },
  "reminders.send": { module: "Home", subModule: "Reminders", label: "Reminders" },
  "approvals.reminders": { module: "Requests", subModule: "Approvals", label: "Approval reminders" },
  "tasks.start-reminders": { module: "Tasks", subModule: "Reminders", label: "Task start reminders" },
  "tasks.end-reminders": { module: "Tasks", subModule: "Reminders", label: "Task end reminders" },
  "automation.timers": { module: "Automation", subModule: "Timers", label: "Rule timers" },
  "automation.webhooks": { module: "Automation", subModule: "Webhooks", label: "Webhook delivery" },
};

/** The counts a job reports that are above zero ("archived 3"), from a number or a flat object. */
export function workDone(result: unknown): string[] {
  if (typeof result === "number") return result > 0 ? [String(result)] : [];
  if (!result || typeof result !== "object") return [];
  return Object.entries(result as Record<string, unknown>)
    .filter(([, v]) => typeof v === "number" && v > 0)
    .map(([k, v]) => `${k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()} ${v}`);
}

/**
 * Runs a scheduled job and logs it: a line when it changed something, an error with the
 * message as the probable cause when it fails (the error is passed on). Each run is recorded in
 * the job's status (Phase 166); `failedOf` names a result that counts as a failure without an
 * error (a mailbox whose settings cannot be used), which the status keeps and the log does not.
 */
export async function runLoggedJob<T>(name: string, run: () => Promise<T>, failedOf?: (result: T) => string | null): Promise<T> {
  const label = JOB_LABELS[name] ?? { module: "System", subModule: name, label: name };
  const startedAt = new Date();
  try {
    const result = await run();
    await recordJobRun(name, startedAt, failedOf?.(result) ?? null);
    const done = workDone(result);
    if (done.length) await logSystem({ message: `${label.label} ran: ${done.join(", ")}.`, module: label.module, subModule: label.subModule, action: "Run" });
    return result;
  } catch (err) {
    await recordJobRun(name, startedAt, err instanceof Error ? err.message : String(err));
    await logSystem({
      message: `${label.label} failed.`,
      module: label.module,
      subModule: label.subModule,
      action: "Run",
      type: "ERROR",
      probableCause: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

/** Removes entries older than the keeping period (Phase 381: from Setup > Data retention). Phase 396: kept errors and alert posts go with them. */
export async function purgeSystemLog(now = new Date(), days?: number) {
  // Never less than the 180 days, whoever asks.
  const keep = Math.max(SYSTEM_LOG_MIN_DAYS, days ?? (await retentionSettings()).systemLogDays);
  await purgeAppErrors(daysBefore(now, keep));
  await db.alertPost.deleteMany({ where: { createdAt: { lt: daysBefore(now, keep) } } });
  return (await db.systemLog.deleteMany({ where: { createdAt: { lt: daysBefore(now, keep) } } })).count;
}

// Filters ----------------------------------------------------------------------------------

export type SystemLogParams = { q: string; type: "" | SystemLogType; module: string; range: RangeKey | ""; from: string; to: string };

export function parseSystemLogParams(sp: Record<string, string | string[] | undefined>): SystemLogParams {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : "");
  const type = s("type");
  return {
    q: s("q").slice(0, 100),
    type: type === "INFO" || type === "ERROR" ? type : "",
    module: s("module").slice(0, 60),
    range: (s("range") in RANGES ? s("range") : "") as RangeKey | "",
    from: day(s("from")),
    to: day(s("to")),
  };
}

export function systemLogWhere(p: SystemLogParams, now = new Date()): Prisma.SystemLogWhereInput {
  const and: Prisma.SystemLogWhereInput[] = [];
  if (p.type) and.push({ type: p.type });
  if (p.module) and.push({ module: p.module });
  const span = rangeSpan(p, now);
  if (span) and.push({ createdAt: span });
  if (p.q) {
    const has = { contains: p.q, mode: "insensitive" as const };
    and.push({ OR: [{ message: has }, { subModule: has }, { probableCause: has }] });
  }
  return and.length ? { AND: and } : {};
}

export function systemLogQuery(p: SystemLogParams, page = 1) {
  const out = new URLSearchParams();
  for (const k of ["q", "type", "module", "range"] as const) if (p[k]) out.set(k, p[k]);
  if (p.range === "custom" && p.from) out.set("from", p.from);
  if (p.range === "custom" && p.to) out.set("to", p.to);
  if (page > 1) out.set("page", String(page));
  const s = out.toString();
  return s ? `?${s}` : "";
}
