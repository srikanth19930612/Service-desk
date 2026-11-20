// Phase 243: a request's History as the reference shows it: the entries by day, newest first, with a
// filter by operation (what was done) or field (what changed), and by period. The filter offers the
// operations and fields this request's history holds, so no choice comes back empty. Pure.

import type { DateTimeFormat } from "@/lib/date-format";
import { formatDate } from "@/lib/time";
import { dayKey } from "./conversation-days";
import type { FieldChange } from "./history";
import { timeFilterSpan } from "./time-filter";

/** The reference's periods, in its order. */
export const HISTORY_RANGES = {
  all: "All",
  today: "Today",
  last7: "Last 7 days",
  last30: "Last 30 days",
  this_month: "This month",
  last_month: "Last month",
  custom: "Custom range",
} as const;
export type HistoryRange = keyof typeof HISTORY_RANGES;
export const isHistoryRange = (v: unknown): v is HistoryRange => typeof v === "string" && Object.hasOwn(HISTORY_RANGES, v);

export type HistoryFilter = { ops: string[]; fields: string[]; range: HistoryRange; from: string; to: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const many = (v: string | string[] | undefined) => [...new Set((Array.isArray(v) ? v : v ? [v] : []).map((s) => s.trim()).filter(Boolean))].slice(0, 50);

/** The filter from the address: hop (operations), hfield (fields), hrange, and hfrom / hto for a custom range. */
export function parseHistoryFilter(sp: Record<string, string | string[] | undefined>): HistoryFilter {
  const range = isHistoryRange(sp.hrange) ? sp.hrange : "all";
  const day = (v: unknown) => (typeof v === "string" && DAY.test(v) ? v : "");
  return { ops: many(sp.hop), fields: many(sp.hfield), range, from: range === "custom" ? day(sp.hfrom) : "", to: range === "custom" ? day(sp.hto) : "" };
}

/** Whether the filter narrows anything. */
export const isHistoryFiltered = (f: HistoryFilter) => f.ops.length > 0 || f.fields.length > 0 || f.range !== "all";

export type HistoryItem = { at: Date; action: string; changes: FieldChange[] };

/** An entry's field changes, from what was stored (only well-formed ones). */
export function changesOf(data: unknown): FieldChange[] {
  const list = data && typeof data === "object" && !Array.isArray(data) ? (data as { changes?: unknown }).changes : undefined;
  if (!Array.isArray(list)) return [];
  return list.filter((c): c is FieldChange => Boolean(c) && typeof c === "object" && typeof (c as FieldChange).field === "string" && typeof (c as FieldChange).label === "string");
}

const byLabel = <T extends { label: string }>(a: T, b: T) => a.label.localeCompare(b.label, "en", { sensitivity: "base" });

/**
 * What the filter offers, each by name: the operations done on the request, the request's own fields
 * that changed, and its additional fields (`cf.` keys) that changed. A field shows its latest label.
 */
export function historyChoices(items: readonly HistoryItem[], labelOf: (action: string) => string) {
  const ops = new Map<string, string>();
  const fields = new Map<string, string>();
  // Newest first: the first label seen for a field is its latest.
  for (const item of items) {
    if (!ops.has(item.action)) ops.set(item.action, labelOf(item.action));
    for (const c of item.changes) if (!fields.has(c.field)) fields.set(c.field, c.label);
  }
  const entries = (m: Map<string, string>) => [...m].map(([value, label]) => ({ value, label }));
  const all = entries(fields);
  return {
    ops: entries(ops).sort(byLabel),
    fields: all.filter((f) => !f.value.startsWith("cf.")).sort(byLabel),
    additional: all.filter((f) => f.value.startsWith("cf.")).sort(byLabel),
  };
}

/**
 * The entries the filter keeps: within the period (in the reader's zone), and, when operations or
 * fields are chosen, those of a chosen operation or changing a chosen field.
 */
export function filterHistory<T extends HistoryItem>(items: readonly T[], f: HistoryFilter, now: Date, zone: string): T[] {
  // The periods are the request list's own (Phase 238): whole days in the reader's zone.
  const span = timeFilterSpan({ range: f.range, from: f.from, to: f.to }, now, zone);
  const ops = new Set(f.ops);
  const fields = new Set(f.fields);
  const picked = ops.size > 0 || fields.size > 0;
  return items.filter((item) => {
    const t = item.at.getTime();
    if (span?.gte && t < span.gte.getTime()) return false;
    if (span?.lt && t >= span.lt.getTime()) return false;
    return !picked || ops.has(item.action) || item.changes.some((c) => fields.has(c.field));
  });
}

/** The entries (newest first) in runs of one day each, in the reader's zone, each named by its date. */
export function historyDays<T extends { at: Date }>(items: readonly T[], zone: string, pattern?: DateTimeFormat) {
  const days: { key: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const key = dayKey(item.at, zone);
    const last = days.at(-1);
    if (last?.key === key) last.items.push(item);
    else days.push({ key, label: formatDate(item.at, zone, pattern), items: [item] });
  }
  return days;
}
