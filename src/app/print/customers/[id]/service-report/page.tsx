import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { PrintButton } from "@/components/print-button";
import { can, requireUser } from "@/lib/auth/session";
import { dayText } from "@/lib/history-values";
import { instanceSettings, logoUrl } from "@/lib/instance";
import { formatRef } from "@/lib/requests/ref";
import { monthlyServiceReport, type Kept } from "@/lib/service-contracts/monthly-report";
import { getSetting } from "@/lib/settings";
import { formatDate, formatDateTime } from "@/lib/time";

const th = "border-b border-slate-400 px-2 py-1 text-left font-semibold";
const td = "border-b border-slate-200 px-2 py-1 align-top";
const h2 = "mb-2 mt-6 text-[1.15em] font-semibold";

const share = (k: Kept) => (k.met + k.missed ? `${Math.round((k.met / (k.met + k.missed)) * 100)}%` : "—");
const keptText = (k: Kept, what: string) => (k.met + k.missed ? `${k.met} of ${k.met + k.missed} ${what} in time` : `No ${what} had a time promised`);

function Figure({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded border border-slate-300 px-3 py-2">
      <p className="text-[0.85em] text-slate-600">{label}</p>
      <p className="text-[1.6em] font-semibold leading-tight">{value}</p>
      {note ? <p className="text-[0.85em] text-slate-600">{note}</p> : null}
    </div>
  );
}

/**
 * Phase 424: the monthly service report for one customer, laid out for paper (print it, or save it
 * as a PDF from the print dialog). For those who may see reports; it shows only the requests and
 * contracts the reader's own rights allow. Nothing here is sent to the customer by the desk.
 */
export default async function CustomerServiceReportPage({ params, searchParams }: PageProps<"/print/customers/[id]/service-report">) {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const { id } = await params;
  const sp = await searchParams;
  const [report, instance, requests] = await Promise.all([monthlyServiceReport(user, id, typeof sp.month === "string" ? sp.month : null), instanceSettings(), getSetting("requests")]);
  if (!report) notFound();
  const { month, zone } = report;
  const ref = (r: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" }) => formatRef(r, requests);
  const at = (d: Date | null) => (d ? formatDate(d, zone) : "—");
  const link = (key: string) => `/print/customers/${report.customer.id}/service-report?month=${key}`;

  return (
    <main className="mx-auto w-full max-w-5xl bg-white p-6 text-[13px] text-slate-900 print:max-w-none print:p-0" data-service-report>
      <div className="mb-4 flex items-start justify-between gap-4 border-b border-slate-300 pb-3">
        <div className="space-y-1">
          {instance.logo ? <Image src={logoUrl(instance.logo)} alt="" width={160} height={36} unoptimized className="h-9 w-auto object-contain" /> : null}
          <p className="text-[1.2em] font-semibold">{instance.name}</p>
          <h1 className="text-[1.5em] font-semibold">Service report: {report.customer.name}</h1>
          <p className="text-[1.15em]">{month.label}</p>
          <p className="text-slate-600">
            Prepared by {user.name} on {formatDateTime(new Date())}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2 print:hidden">
          <PrintButton />
          <p className="text-[0.9em]">
            <Link href={link(month.previous)} className="text-indigo-700 hover:underline">
              Earlier month
            </Link>
            {" · "}
            <Link href={link(month.next)} className="text-indigo-700 hover:underline">
              Later month
            </Link>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-report-figures>
        <Figure label="Requests raised" value={report.raised} />
        <Figure label="Requests completed" value={report.completed} note={report.averageResolutionHours === null ? undefined : `${report.averageResolutionHours.toFixed(1)} hours on average, raised to resolved`} />
        <Figure label="Open at the end of the month" value={report.openAtEnd} />
        <Figure label="Hours logged" value={report.hoursLogged.toFixed(1)} />
        <Figure label="First response in time" value={share(report.response)} note={keptText(report.response, "first responses")} />
        <Figure label="Resolved in time" value={share(report.resolution)} note={keptText(report.resolution, "resolutions")} />
        <Figure label="Visits done" value={report.contracts ? report.visitsDone.length : "—"} />
        <Figure label="Visits missed" value={report.contracts ? report.visitsMissed.length : "—"} />
      </div>

      {report.contracts?.length ? (
        <>
          <h2 className={h2}>Contracts in force</h2>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {["Contract", "Kind", "From", "To"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.contracts.map((c) => (
                <tr key={c.ref}>
                  <td className={td}>
                    {c.ref} {c.name}
                    {c.terms ? <div className="text-[0.9em] text-slate-600">{c.terms}</div> : null}
                  </td>
                  <td className={td}>{c.kind}</td>
                  <td className={td}>{dayText(c.startDate)}</td>
                  <td className={td}>{dayText(c.endDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {report.raised ? (
        <div className="grid gap-x-8 sm:grid-cols-2">
          {(
            [
              ["Raised, by priority", report.byPriority],
              ["Raised, by category", report.byCategory],
            ] as const
          ).map(([title, rows]) => (
            <div key={title}>
              <h2 className={h2}>{title}</h2>
              <table className="w-full border-collapse">
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name}>
                      <td className={td}>{r.name}</td>
                      <td className={`${td} w-16 text-right`}>{r.raised}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ) : null}

      {report.contracts && report.visitsDone.length + report.visitsMissed.length + report.visitsNext.length ? (
        <>
          <h2 className={h2}>Visits</h2>
          <table className="w-full border-collapse" data-report-visits>
            <thead>
              <tr>
                {["Planned for", "", "Site", "Contract", "Note"].map((h, i) => (
                  <th key={i} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["Done", report.visitsDone],
                  ["Missed", report.visitsMissed],
                  ["Coming up", report.visitsNext],
                ] as const
              ).flatMap(([word, rows]) =>
                rows.map((v, i) => (
                  <tr key={`${word}-${i}`}>
                    <td className={td}>{dayText(v.plannedFor)}</td>
                    <td className={td}>{v.doneOn ? `Done on ${dayText(v.doneOn)}` : word}</td>
                    <td className={td}>{v.site ?? "—"}</td>
                    <td className={td}>{v.contract}</td>
                    <td className={`${td} whitespace-pre-wrap`}>{v.note ?? ""}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </>
      ) : null}

      {(
        [
          ["Completed in the month", report.completedList, report.completed, "Resolved"],
          ["Open at the end of the month", report.openList, report.openAtEnd, "Status"],
        ] as const
      ).map(([title, rows, total, last]) =>
        rows.length ? (
          <div key={title}>
            <h2 className={h2}>
              {title} ({total})
            </h2>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {["Request", "Subject", "Priority", "Raised", last].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.number}>
                    <td className={`${td} whitespace-nowrap`}>{ref(r)}</td>
                    <td className={td}>{r.subject}</td>
                    <td className={td}>{r.priority ?? "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>{at(r.createdAt)}</td>
                    <td className={`${td} whitespace-nowrap`}>{last === "Resolved" ? at(r.resolvedAt) : r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length < total ? <p className="mt-1 text-slate-600">The first {rows.length} are listed.</p> : null}
          </div>
        ) : null,
      )}

      {!report.raised && !report.completed && !report.openAtEnd ? <p className="mt-6">No requests for this customer in {month.label}.</p> : null}
    </main>
  );
}