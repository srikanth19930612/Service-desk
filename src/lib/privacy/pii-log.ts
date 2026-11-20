// Phase 253: the PII log (Setup > Data administration > PII log), as the reference's PII/ePHI Log:
// who did what with personal information. Entries are written with the action they record (an
// action whose entry cannot be written fails), never hold personal values, and cannot be deleted
// in the app.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { ReportConfig } from "@/lib/reports/config";
import { RANGES, rangeSpan, type RangeKey } from "@/lib/requests/queries";

type Tx = Prisma.TransactionClient | typeof db;

export const PII_LOG_PAGE_SIZE = 50;
/** The reference's Type column; ours has no ePHI distinction, so every entry is "PII". */
export const PII_TYPE = "PII";

export type PiiLogEntry = { message: string; module: string; subModule?: string | null; action: string; actorId?: string | null };

/** Writes an entry; throws when it cannot, so the action it records fails with it. */
export async function logPii(entry: PiiLogEntry, tx: Tx = db) {
  await tx.piiLog.create({
    data: { message: entry.message.slice(0, 1000), module: entry.module, subModule: entry.subModule ?? null, action: entry.action, type: PII_TYPE, actorId: entry.actorId ?? null },
  });
}

/** The labels of the additional request fields holding PII among `keys` (`cf.<key>` or plain keys). */
export async function piiRequestFieldsIn(keys: Iterable<string>, tx: Tx = db) {
  const wanted = [...new Set([...keys].map((k) => k.replace(/^cf\./, "")))];
  if (!wanted.length) return [];
  const rows = await tx.customField.findMany({ where: { key: { in: wanted }, holdsPii: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { label: true } });
  return rows.map((r) => r.label);
}

/**
 * The PII request fields whose values a report shows: its groupings (their labels are values) and,
 * for a list, its columns. Only request reports carry additional fields.
 */
export async function reportPiiFields(config: Pick<ReportConfig, "dataset" | "type" | "groupBy" | "groupBy2" | "listGroupBy" | "columns">, tx: Tx = db) {
  if (config.dataset !== "requests") return [];
  const keys =
    config.type === "summary" ? [config.groupBy] : config.type === "matrix" ? [config.groupBy, config.groupBy2] : config.type === "tabular" ? [...config.columns, config.listGroupBy] : [];
  return piiRequestFieldsIn(keys.filter((k): k is string => Boolean(k?.startsWith("cf."))), tx);
}

export { listOf, questionPiiChanges } from "./pii-log-text";

// Filters ----------------------------------------------------------------------------------

export type PiiLogParams = { q: string; module: string; range: RangeKey | ""; from: string; to: string };

export function parsePiiLogParams(sp: Record<string, string | string[] | undefined>): PiiLogParams {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : "");
  return { q: s("q").slice(0, 100), module: s("module").slice(0, 60), range: (s("range") in RANGES ? s("range") : "") as RangeKey | "", from: day(s("from")), to: day(s("to")) };
}

export function piiLogWhere(p: PiiLogParams, now = new Date()): Prisma.PiiLogWhereInput {
  const and: Prisma.PiiLogWhereInput[] = [];
  if (p.module) and.push({ module: p.module });
  const span = rangeSpan(p, now);
  if (span) and.push({ createdAt: span });
  if (p.q) {
    const has = { contains: p.q, mode: "insensitive" as const };
    and.push({ OR: [{ message: has }, { subModule: has }, { action: has }] });
  }
  return and.length ? { AND: and } : {};
}

export function piiLogQuery(p: PiiLogParams, page = 1) {
  const out = new URLSearchParams();
  for (const k of ["q", "module", "range"] as const) if (p[k]) out.set(k, p[k]);
  if (p.range === "custom" && p.from) out.set("from", p.from);
  if (p.range === "custom" && p.to) out.set("to", p.to);
  if (page > 1) out.set("page", String(page));
  const s = out.toString();
  return s ? `?${s}` : "";
}
