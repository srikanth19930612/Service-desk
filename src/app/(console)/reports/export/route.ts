import { can, getCurrentUser } from "@/lib/auth/session";
import { csvLine } from "@/lib/csv-out";
import { decodeConfig } from "@/lib/reports/config";
import { runReport } from "@/lib/reports/run";
import { listOf, logPii, reportPiiFields } from "@/lib/privacy/pii-log";

/** CSV of a report, run with the downloader's own access. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!can(user, "reports", "view")) return new Response("Forbidden", { status: 403 });
  const config = decodeConfig(new URL(request.url).searchParams.get("c"));
  if (!config) return new Response("Bad report settings", { status: 400 });
  const outcome = await runReport(config, user);
  if (!outcome.ok) return new Response(outcome.error, { status: 400 });
  const r = outcome.result;
  const lines: string[] = [];
  if (r.kind === "summary") {
    lines.push(csvLine([r.groupLabel, r.measureLabel]));
    for (const row of r.rows) lines.push(csvLine([row.label, Number.isNaN(row.value) ? "" : Number(row.value.toFixed(2))]));
  } else if (r.kind === "matrix") {
    lines.push(csvLine([r.rowLabel, ...r.colKeys.map((c) => c.label)]));
    for (const row of r.rowKeys) lines.push(csvLine([row.label, ...r.colKeys.map((c) => r.cells[`${row.key}|${c.key}`] ?? 0)]));
  } else if (r.kind === "timeseries") {
    lines.push(csvLine(["Period start", "Records"]));
    for (const b of r.buckets) lines.push(csvLine([b.key, b.value]));
  } else {
    // A grouped list leads with its group, so a spreadsheet can sort and filter by it.
    const groupOf = (k?: string) => r.groups?.find((g) => g.key === k)?.label ?? "";
    lines.push(csvLine(r.groups ? [r.groupLabel, ...r.headers] : r.headers));
    for (const row of r.rows) lines.push(csvLine(r.groups ? [groupOf(row.group), ...row.cells] : row.cells));
  }
  // Phase 253: a report showing PII fields goes into the PII log first (no log, no file).
  const pii = await reportPiiFields(config);
  if (pii.length && lines.length > 1) {
    await logPii({ message: `Requests report exported (${lines.length - 1} ${lines.length === 2 ? "row" : "rows"}) with PII fields: ${listOf(pii)}.`, module: "Reports", subModule: "Export", action: "Export", actorId: user.id });
  }
  if ("partial" in r && r.partial) lines.push(csvLine(["(partial: the report reached its row limit)"]));
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${outcome.dataset.key}-report.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
