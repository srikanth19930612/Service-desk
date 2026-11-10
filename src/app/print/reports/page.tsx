import { DateTime } from "luxon";
import { redirect } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import Image from "next/image";
import { PrintButton } from "@/components/print-button";
import { can, requireUser } from "@/lib/auth/session";
import { instanceSettings, logoUrl } from "@/lib/instance";
import { decodeConfig } from "@/lib/reports/config";
import { cellText, formatReportDate, type ReportLook } from "@/lib/reports/format";
import { EMPTY, runReport } from "@/lib/reports/run";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const th = "border-b border-slate-400 px-2 py-1 text-left font-semibold";
const td = "border-b border-slate-200 px-2 py-1 align-top";

/**
 * A report laid out for paper, as the reference's Print preview: the desk's logo and name, the
 * report's title, who ran it and when, then its table. The Report settings set the text size,
 * whether the title heads every page and whether each group of a grouped list starts a page.
 */
export default async function PrintReportPage({ searchParams }: PageProps<"/print/reports">) {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const config = decodeConfig(typeof sp.c === "string" ? sp.c : null);
  const title = typeof sp.title === "string" && sp.title.trim() ? sp.title.trim().slice(0, 200) : "Report";
  if (!config) redirect("/reports");
  const [outcome, settings, instance] = await Promise.all([runReport(config, user), getSetting("reports"), instanceSettings()]);
  const now = new Date();

  let body: ReactNode;
  if (!outcome.ok) body = <p role="alert">{outcome.error}</p>;
  else {
    const { result, zone } = outcome;
    const look: ReportLook = { ...settings, zone };
    const named = (key: string, label: string) => (key === EMPTY && settings.emptyValue ? settings.emptyValue : label);
    // Repeated by the browser at the top of each printed page when the setting asks for it.
    const titleRow = (span: number) =>
      settings.titleOnEveryPage ? (
        <tr>
          <th colSpan={span} className="pb-2 text-left text-base font-semibold">
            {title}
          </th>
        </tr>
      ) : null;
    if (result.kind === "tabular") {
      const span = result.headers.length;
      const groups = result.groups ?? [{ key: "", label: "", count: result.rows.length }];
      body = (
        <table className="w-full border-collapse">
          <thead>
            {titleRow(span)}
            <tr>
              {result.headers.map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g, gi) => (
            <tbody key={g.key || "all"} data-group={result.groups ? g.key : undefined} style={settings.onePerPage && result.groups && gi > 0 ? { breakBefore: "page" } : undefined}>
              {result.groups ? (
                <tr>
                  <td colSpan={span} className="px-2 pb-1 pt-3 font-semibold">
                    {result.groupLabel}: {named(g.key, g.label)} ({g.count})
                  </td>
                </tr>
              ) : null}
              {result.rows
                .filter((r) => !result.groups || r.group === g.key)
                .map((r, i) => (
                  <tr key={i}>
                    {r.cells.map((c, j) => (
                      <td key={j} className={td}>
                        {cellText(c, look)}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      );
    } else if (result.kind === "summary") {
      body = (
        <table className="w-full border-collapse">
          <thead>
            {titleRow(2)}
            <tr>
              <th className={th}>{result.groupLabel}</th>
              <th className={th}>{result.measureLabel}</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((r) => (
              <tr key={r.key}>
                <td className={td}>{named(r.key, r.label)}</td>
                <td className={td}>{r.display}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    } else if (result.kind === "matrix") {
      body = (
        <table className="w-full border-collapse">
          <thead>
            {titleRow(result.colKeys.length + 1)}
            <tr>
              <th className={th}>
                {result.rowLabel} \ {result.colLabel}
              </th>
              {result.colKeys.map((c) => (
                <th key={c.key} className={th}>
                  {named(c.key, c.label)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rowKeys.map((r) => (
              <tr key={r.key}>
                <td className={td}>{named(r.key, r.label)}</td>
                {result.colKeys.map((c) => (
                  <td key={c.key} className={td}>
                    {result.cells[`${r.key}|${c.key}`] ?? 0}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    } else {
      body = (
        <table className="w-full border-collapse">
          <thead>
            {titleRow(2)}
            <tr>
              <th className={th}>Period</th>
              <th className={th}>Records</th>
            </tr>
          </thead>
          <tbody>
            {result.buckets.map((b) => (
              <tr key={b.key}>
                <td className={td}>
                  {result.interval === "month" ? b.label : `${result.interval === "week" ? "Week of " : ""}${formatReportDate(DateTime.fromISO(b.key, { zone }).toJSDate(), settings.groupDateFormat, zone)}`}
                </td>
                <td className={td}>{b.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl bg-white p-6 text-slate-900 print:max-w-none print:p-0" style={{ fontSize: `${settings.fontSize}px` }}>
      <div className="mb-4 flex items-start justify-between gap-4 border-b border-slate-300 pb-3">
        <div className="space-y-1">
          {instance.logo ? <Image src={logoUrl(instance.logo)} alt="" width={160} height={36} unoptimized className="h-9 w-auto object-contain" /> : null}
          <p className="text-[1.4em] font-semibold">{instance.name}</p>
          <h1 className="text-[1.3em] font-semibold">{title}</h1>
          <p>
            Generated by {user.name} · Created on {formatDateTime(now)}
          </p>
          {outcome.ok ? <p>{outcome.periodLabel}</p> : null}
        </div>
        <PrintButton />
      </div>
      <Fragment>{body}</Fragment>
    </main>
  );
}
