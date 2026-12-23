// Phase 381: Setup > Data retention. How long the worker's clean-ups keep things, set by an
// administrator instead of fixed in code: days in the trash (contracts, projects, milestones,
// purchase orders), bell notifications read and unread, and the System log. Defaults are the
// periods that were fixed before (30, 90, 365), so nothing changes until someone saves; the System
// log's is 180 days since Phase 414, and never less.
// A shorter period deletes what is already older at the next clean-up, so saving one that would
// delete something asks first, with the counts.
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";

export type RetentionSettings = SettingValue<"retention">;

const DAY_MS = 86_400_000;
export const MAX_RETENTION_DAYS = 3650;
/**
 * Phase 414: the System log is kept at least this long, whatever is saved. Security rules ask for
 * 180 days of logs (in India, the CERT-In Directions of 2022), and a log that an administrator can
 * cut short tells little about what that administrator did.
 */
export const SYSTEM_LOG_MIN_DAYS = 180;

/** The moment `days` before `now`: what is older goes. Pure. */
export const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

/** The periods in force. A System log period saved before Phase 414 counts as the 180 days it must now be. */
export const retentionSettings = async (): Promise<RetentionSettings> => {
  const s = await getSetting("retention");
  return { ...s, systemLogDays: Math.max(SYSTEM_LOG_MIN_DAYS, s.systemLogDays) };
};

/** Days a trashed contract, project, milestone or purchase order is kept before it goes for good. */
export const trashDays = async () => (await getSetting("retention")).trashDays;

/** When each clean-up runs (worker/jobs.ts), as the page and the confirmation say it. */
export const CLEAN_UP_TIMES = {
  trash: "the daily trash clean-ups, from 03:30",
  hourly: "the hourly clean-up",
} as const;

const days = (label: string) =>
  z.coerce
    .number({ message: `Give a number of days for ${label}.` })
    .int("Give a whole number of days.")
    .min(1, "Keep for at least 1 day.")
    .max(MAX_RETENTION_DAYS, `Keep for ${MAX_RETENTION_DAYS} days at most.`);

const form = z.object({
  trashDays: days("the trash"),
  notificationReadDays: days("read notifications"),
  notificationUnreadDays: days("all notifications"),
  systemLogDays: days("the System log").min(SYSTEM_LOG_MIN_DAYS, `Keep the System log for at least ${SYSTEM_LOG_MIN_DAYS} days.`),
});

export type RetentionInput = z.input<typeof form> & { confirm?: boolean };
type Actor = { id: string };
export type RetentionResult =
  | { ok: true; settings: RetentionSettings }
  | { ok: false; fieldErrors: Record<string, string[]> }
  /** Saving would delete these at the next clean-ups: ask, then save with `confirm`. */
  | { ok: false; confirm: string[] };

/** "1 contract", "3 purchase orders". Pure. */
export const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Fields whose period got shorter. Pure. */
export function shortened(before: RetentionSettings, next: RetentionSettings): (keyof RetentionSettings)[] {
  return (Object.keys(next) as (keyof RetentionSettings)[]).filter((k) => next[k] < before[k]);
}

/**
 * What the next clean-ups would delete under `next` that `before` keeps, one line per kind, for
 * the periods made shorter. Counts what is older than the new limit: anything older than the old
 * one has already gone (or goes at the next run either way).
 */
export async function wouldDelete(before: RetentionSettings, next: RetentionSettings, now = new Date()): Promise<string[]> {
  const lines: string[] = [];
  const short = new Set(shortened(before, next));
  if (short.has("trashDays")) {
    const lt = daysBefore(now, next.trashDays);
    const [contracts, projects, milestones, purchases] = await Promise.all([
      db.contract.count({ where: { isDeleted: true, deletedAt: { lt } } }),
      db.project.count({ where: { isDeleted: true, deletedAt: { lt } } }),
      db.projectMilestone.count({ where: { deletedAt: { lt } } }),
      db.purchaseOrder.count({ where: { deletedAt: { lt } } }),
    ]);
    const parts = [
      contracts ? counted(contracts, "contract", "contracts") : "",
      projects ? counted(projects, "project", "projects") : "",
      milestones ? counted(milestones, "milestone", "milestones") : "",
      purchases ? counted(purchases, "purchase order", "purchase orders") : "",
    ].filter(Boolean);
    if (parts.length) lines.push(`In the trash: ${parts.join(", ")}, deleted for good at ${CLEAN_UP_TIMES.trash}.`);
  }
  if (short.has("notificationReadDays") || short.has("notificationUnreadDays")) {
    const n = await db.notification.count({ where: notificationPurgeWhere(next, now) });
    if (n) lines.push(`${counted(n, "bell notification", "bell notifications")}, deleted at ${CLEAN_UP_TIMES.hourly}.`);
  }
  if (short.has("systemLogDays")) {
    const n = await db.systemLog.count({ where: { createdAt: { lt: daysBefore(now, next.systemLogDays) } } });
    if (n) lines.push(`${counted(n, "System log entry", "System log entries")}, deleted at ${CLEAN_UP_TIMES.hourly}.`);
  }
  return lines;
}

/** The notifications the hourly clean-up deletes: read ones past their days, any past the longer limit. */
export function notificationPurgeWhere(keep: Pick<RetentionSettings, "notificationReadDays" | "notificationUnreadDays">, now: Date) {
  return {
    OR: [
      { readAt: { not: null }, createdAt: { lt: daysBefore(now, keep.notificationReadDays) } },
      { createdAt: { lt: daysBefore(now, keep.notificationUnreadDays) } },
    ],
  };
}

/** Saves the periods. A shorter one that would delete something is refused until `confirm` is set. */
export async function saveRetentionSettings(input: RetentionInput, actor: Actor, now = new Date()): Promise<RetentionResult> {
  const parsed = form.safeParse(input);
  const fieldErrors: Record<string, string[]> = parsed.success ? {} : (z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  if (parsed.success && parsed.data.notificationUnreadDays < parsed.data.notificationReadDays) {
    fieldErrors.notificationUnreadDays = ["Keep all notifications at least as long as read ones."];
  }
  if (!parsed.success || Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

  const before = await retentionSettings();
  const next: RetentionSettings = parsed.data;
  if (!input.confirm) {
    const lines = await wouldDelete(before, next, now);
    if (lines.length) return { ok: false, confirm: lines };
  }
  await saveSetting("retention", next);
  const changed = (Object.keys(next) as (keyof RetentionSettings)[]).filter((k) => next[k] !== before[k]);
  if (changed.length) {
    await audit({
      actorId: actor.id,
      action: "update",
      entityType: "Setting.retention",
      changes: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: next[k] }])),
    });
  }
  return { ok: true, settings: next };
}
