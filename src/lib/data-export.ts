// Export Data (Setup > Export data), as in the reference: the records of one or more modules,
// optionally only those created within a range of days, as CSV (one file per module, zipped
// when there are several) or XLSX (a sheet per module), at most 3,000 rows per module. Each
// module uses its report data set: every column, the creator's own access, newest first.
import { DateTime } from "luxon";
import type { CurrentUser } from "@/lib/auth/user-context";
import { audit } from "@/lib/audit";
import { csvLine } from "@/lib/csv-out";
import { db } from "@/lib/db";
import { DATASETS, resolveDataset, type RunContext } from "@/lib/reports/datasets";
import { listOf, logPii, piiRequestFieldsIn } from "@/lib/privacy/pii-log";
import { getSetting } from "@/lib/settings";
import { removeFiles, saveBuffer } from "@/lib/storage";
import { appTimeZone } from "@/lib/time";
import { xlsx, type Sheet } from "@/lib/xlsx";
import { zip } from "@/lib/zip";

export const EXPORT_ROW_LIMIT = 3000;

/** The modules on offer to this person: the report data sets they may read. */
export function exportModules(user: CurrentUser) {
  return Object.values(DATASETS)
    .filter((d) => d.scope(user) !== null)
    .map((d) => ({ key: d.key, label: d.label }));
}

export type ExportInput = { modules: string[]; from: string; to: string; format: "CSV" | "XLSX" };

export class ExportError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const cellText = (v: string | number | Date | null) => (v instanceof Date ? v.toISOString() : v);

/** One module's table: headers and up to EXPORT_ROW_LIMIT rows, newest first. */
async function table(user: CurrentUser, key: string, span: { gte?: Date; lt?: Date } | null, ctx: RunContext): Promise<Sheet & { key: string; columnKeys: string[] }> {
  const ds = await resolveDataset(key);
  const scope = ds?.scope(user);
  if (!ds || !scope) throw new ExportError("You cannot export that module.", { modules: ["Not available to you."] });
  const date = ds.dates[0].key;
  const where = { AND: [scope, span ? { [date]: span } : {}] };
  const select = Object.assign({ [date]: true }, ds.hrefSelect, ...ds.columns.map((c) => c.select));
  const rows = await ds.delegate().findMany({ where, select, orderBy: { [date]: "desc" }, take: EXPORT_ROW_LIMIT });
  return { key, name: ds.label, headers: ds.columns.map((c) => c.label), columnKeys: ds.columns.map((c) => c.key), rows: rows.map((r) => ds.columns.map((c) => c.read(r, ctx))) };
}

/**
 * Runs an export for `user` and keeps its file. The job is recorded first, so a failure shows
 * on the page with its reason.
 */
export async function runExport(user: CurrentUser, input: ExportInput) {
  const allowed = new Set(exportModules(user).map((m) => m.key));
  const modules = [...new Set(input.modules)].filter((m) => allowed.has(m));
  if (!modules.length) throw new ExportError("Choose at least one module.", { modules: ["Choose at least one module."] });
  const zone = appTimeZone();
  const day = (v: string) => (v ? DateTime.fromISO(v, { zone }).startOf("day") : null);
  const from = day(input.from);
  const to = day(input.to);
  if ((from && !from.isValid) || (to && !to.isValid)) throw new ExportError("Enter dates as shown.", { from: ["Enter a date."] });
  if (from && to && to < from) throw new ExportError("The range ends before it starts.", { to: ["Before the start."] });
  const span = from || to ? { ...(from ? { gte: from.toJSDate() } : {}), ...(to ? { lt: to.plus({ days: 1 }).toJSDate() } : {}) } : null;

  const job = await db.dataExport.create({
    data: { createdById: user.id, modules, fromDate: from?.toJSDate() ?? null, toDate: to?.toJSDate() ?? null, format: input.format },
  });
  try {
    const [requests, itsm, solutions] = await Promise.all([getSetting("requests"), getSetting("itsm"), getSetting("solutions")]);
    const ctx: RunContext = { requests, itsm, solutionPrefix: solutions.prefix, zone };
    const tables = [];
    for (const m of modules) tables.push(await table(user, m, span, ctx));
    const stamp = DateTime.now().setZone(zone).toFormat("yyyy-MM-dd-HHmm");
    const csv = (t: Sheet) => `﻿${[csvLine(t.headers), ...t.rows.map((r) => csvLine(r.map(cellText)))].join("\r\n")}\r\n`;
    let file: { name: string; type: string; data: Uint8Array };
    if (input.format === "XLSX") {
      file = { name: `export-${stamp}.xlsx`, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: xlsx(tables) };
    } else if (tables.length === 1) {
      file = { name: `${tables[0].key}-${stamp}.csv`, type: "text/csv", data: new TextEncoder().encode(csv(tables[0])) };
    } else {
      file = { name: `export-${stamp}.zip`, type: "application/zip", data: zip(tables.map((t) => ({ name: `${t.key}.csv`, data: csv(t) }))) };
    }
    const counts = Object.fromEntries(tables.map((t) => [t.key, t.rows.length]));
    // Phase 253: requests carry every active additional field; those holding PII go into the PII
    // log before the file is kept (no log, no file).
    if (counts.requests) {
      const pii = await piiRequestFieldsIn(tables.find((t) => t.key === "requests")!.columnKeys);
      if (pii.length) await logPii({ message: `${counts.requests} ${counts.requests === 1 ? "request" : "requests"} exported in Export data with PII fields: ${listOf(pii)}.`, module: "Admin", subModule: "Export data", action: "Export", actorId: user.id });
    }
    const stored = await saveBuffer(file.name, file.type, Buffer.from(file.data), { scan: false });
    const done = await db.dataExport.update({
      where: { id: job.id },
      data: { status: "DONE", storageKey: stored.storageKey, fileName: file.name, counts, finishedAt: new Date() },
    });
    await audit({ actorId: user.id, action: "create", entityType: "DataExport", entityId: job.id, changes: { modules, format: input.format, counts } });
    return done;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.dataExport.update({ where: { id: job.id }, data: { status: "FAILED", error: message.slice(0, 500), finishedAt: new Date() } });
    throw err;
  }
}

/** Deletes a job and its file. */
export async function deleteExport(id: string, actorId: string) {
  const job = await db.dataExport.findUnique({ where: { id } });
  if (!job) return;
  await db.dataExport.delete({ where: { id } });
  if (job.storageKey) await removeFiles([{ storageKey: job.storageKey, fileName: job.fileName ?? "export", mimeType: "", size: 0 }]);
  await audit({ actorId, action: "delete", entityType: "DataExport", entityId: id });
}
