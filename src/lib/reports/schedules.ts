// Scheduled report emails. Each recipient gets the report run with their own access; the
// email holds a short summary and a link that needs sign-in (no public links, no attachments).
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { scopeFor } from "@/lib/permissions";
import { formatDateTimeFor } from "@/lib/time";
import { ReportConfigSchema } from "./config";
import { DATASETS } from "./datasets";
import { cellText, type ReportLook } from "./format";
import { EMPTY, runReport, type ReportResult } from "./run";
import { getSetting } from "@/lib/settings";
import { nextRunAfter, type ScheduleTiming } from "./schedule-time";
import { nameSpan } from "@/lib/instance";
import { listOf, logPii, reportPiiFields } from "@/lib/privacy/pii-log";

export class ScheduleError extends Error {}

/** Recipients must be active technicians who can use reports and see the report's data. */
export async function checkRecipients(datasetKey: string, userIds: string[]) {
  const ds = DATASETS[datasetKey];
  const ok: string[] = [];
  const refused: string[] = [];
  for (const id of [...new Set(userIds)]) {
    const u = await loadUserContext(id);
    if (u && u.userType === "TECHNICIAN" && scopeFor(u.grants, "reports", "view") && ds && ds.scope(u)) ok.push(id);
    else refused.push(id);
  }
  return { ok, refused };
}

export async function createSchedule(reportId: string, timing: ScheduleTiming, recipientIds: string[], actorId: string) {
  const report = await db.report.findUnique({ where: { id: reportId } });
  if (!report) throw new ScheduleError("That report no longer exists.");
  const config = ReportConfigSchema.safeParse(report.config);
  if (!config.success) throw new ScheduleError("The report settings can no longer be read.");
  const { ok, refused } = await checkRecipients(config.data.dataset, recipientIds);
  if (!ok.length) throw new ScheduleError("Choose at least one technician who can see this report.");
  if (refused.length) throw new ScheduleError(`${refused.length} chosen person(s) cannot see this report's data. Remove them first.`);
  return db.reportSchedule.create({
    data: { reportId, ...timing, recipientIds: ok, nextRunAt: nextRunAfter(timing, new Date()), createdById: actorId },
  });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** First rows of a result as [header, ...rows], dates and empty values as the Report settings say. */
export function summaryTable(r: ReportResult, look: ReportLook, max = 25): string[][] {
  const cell = (v: string | number | Date | null) => cellText(v, look);
  if (r.kind === "summary") return [[r.groupLabel, r.measureLabel], ...r.rows.slice(0, max).map((x) => [x.key === EMPTY && look.emptyValue ? look.emptyValue : x.label, x.display])];
  if (r.kind === "matrix") {
    const cols = r.colKeys.slice(0, 6);
    return [[r.rowLabel, ...cols.map((c) => c.label)], ...r.rowKeys.slice(0, max).map((row) => [row.label, ...cols.map((c) => String(r.cells[`${row.key}|${c.key}`] ?? 0))])];
  }
  if (r.kind === "timeseries") return [["Period", "Records"], ...r.buckets.slice(-max).map((b) => [b.label, String(b.value)])];
  return [r.headers.slice(0, 5), ...r.rows.slice(0, max).map((row) => row.cells.slice(0, 5).map(cell))];
}

function emailHtml(title: string, note: string, table: string[][], url: string) {
  const [head, ...rows] = table;
  const th = head.map((h) => `<th style="text-align:left;padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#64748b">${esc(h)}</th>`).join("");
  const tr = rows.map((r) => `<tr>${r.map((c) => `<td style="padding:6px 8px;border-bottom:1px solid #f1f5f9;font-size:13px">${esc(c)}</td>`).join("")}</tr>`).join("");
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f172a;background:#f8fafc;padding:24px">
<div style="max-width:680px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:24px">
<h2 style="margin:0 0 8px;font-size:18px">${esc(title)}</h2><p style="margin:0 0 16px;color:#64748b;font-size:13px">${esc(note)}</p>
<table style="border-collapse:collapse;width:100%"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>
<p style="margin:20px 0"><a href="${esc(url)}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">Open the full report</a></p>
<p style="margin:16px 0 0;color:#64748b;font-size:12px">${nameSpan()} · sign-in required · you receive this because the report owner scheduled it for you.</p></div></body></html>`;
}

/**
 * Sends every schedule that is due. Each run is claimed with a guarded update on nextRunAt, so
 * two workers never send the same run. After downtime a schedule sends once, then moves on.
 */
export async function runDueSchedules(now = new Date(), batch = 20) {
  const due = await db.reportSchedule.findMany({ where: { isActive: true, nextRunAt: { lte: now } }, include: { report: true }, take: batch, orderBy: { nextRunAt: "asc" } });
  let sent = 0;
  for (const s of due) {
    const claim = await db.reportSchedule.updateMany({
      where: { id: s.id, nextRunAt: s.nextRunAt, isActive: true },
      data: { nextRunAt: nextRunAfter(s, now), lastRunAt: now },
    });
    if (claim.count !== 1) continue;
    const config = ReportConfigSchema.safeParse(s.report.config);
    if (!config.success) continue;
    const url = `${appUrl()}/reports/${s.reportId}`;
    // Phase 253: the mail shows the report's first rows, so a report showing PII fields is logged.
    const pii = await reportPiiFields(config.data);
    let mailed = 0;
    for (const id of s.recipientIds) {
      const user = await loadUserContext(id);
      // Recipients who lost access since the schedule was made are skipped.
      if (!user || user.userType !== "TECHNICIAN" || !scopeFor(user.grants, "reports", "view")) continue;
      const outcome = await runReport(config.data, user);
      if (!outcome.ok) continue;
      const table = summaryTable(outcome.result, { ...(await getSetting("reports")), zone: outcome.zone });
      const own = await db.user.findUnique({ where: { id }, select: { dateTimeFormat: true, timeZone: true } });
      const note = `${outcome.dataset.label} · ${outcome.periodLabel} · as of ${formatDateTimeFor(own, now)}`;
      await enqueueEmail({
        to: [user.email],
        subject: `Report: ${s.report.name}`,
        text: `${s.report.name}\n${note}\n\n${table.map((r) => r.join(" | ")).join("\n")}\n\n${url}`,
        html: emailHtml(s.report.name, note, table, url),
        entityType: "Report",
        entityId: s.reportId,
      });
      sent++;
      mailed++;
    }
    if (pii.length && mailed) {
      await logPii({ message: `Scheduled report "${s.report.name}" mailed to ${mailed} ${mailed === 1 ? "person" : "people"} with PII fields: ${listOf(pii)}.`, module: "Reports", subModule: "Schedules", action: "Send", actorId: null });
    }
  }
  return { schedules: due.length, emails: sent };
}
