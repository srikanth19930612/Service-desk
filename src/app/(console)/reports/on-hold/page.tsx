import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Card, PageHeader, Select, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { isOnHoldView, ON_HOLD_VIEWS, onHoldReport } from "@/lib/reports/on-hold-report";
import { ELAPSED_CAP, ELAPSED_NONE, ELAPSED_PERIODS, isElapsedPeriod } from "@/lib/reports/time-elapsed-report";
import { formatWorking } from "@/lib/requests/time-elapsed";
import { formatDateTime } from "@/lib/time";

/**
 * Phase 265: the reference's "Time elapsed under On-Hold Status" (with the group and technician
 * assigned while on hold) and "Detailed On-hold Time Periods", for the requests raised in a period.
 */
export default async function OnHoldReportPage({ searchParams }: PageProps<"/reports/on-hold">) {
  const user = await requireUser();
  if (!can(user, "reports", "view") || !can(user, "requests", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const view = isOnHoldView(sp.view) ? sp.view : "time";
  const period = isElapsedPeriod(sp.period) ? sp.period : "last30";
  const { rows, summary, capped } = await onHoldReport(user, period);
  const total = summary.reduce((n, s) => n + s.minutes, 0) || 1;
  const status = (v: string | null) => v ?? ELAPSED_NONE.status;
  const group = (v: string | null) => v ?? ELAPSED_NONE.group;
  const technician = (v: string | null) => v ?? ELAPSED_NONE.technician;
  const requestCells = (r: (typeof rows)[number], span: number) => (
    <>
      <Td rowSpan={span} className="align-top whitespace-nowrap">
        <Link href={`/requests/${r.number}?tab=status-time`} className="text-indigo-700 hover:underline">
          {r.ref}
        </Link>
      </Td>
      <Td rowSpan={span} className="align-top">
        {r.subject}
      </Td>
    </>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: "/reports", label: "Reports" }}
        title={ON_HOLD_VIEWS[view]}
        description={
          view === "time"
            ? "For the requests raised in the period that were put on hold: the working time each spent in each on-hold status, with the group and the technician it had meanwhile, worked out from its history in the working hours of its site."
            : "For the requests raised in the period that were put on hold: each time it was on hold, from when to when, its working time, and the group and the technician it had when the hold began."
        }
      />
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Report</span>
          <Select name="view" options={Object.entries(ON_HOLD_VIEWS).map(([value, l]) => ({ value, label: l }))} defaultValue={view} className="w-72" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Requests raised</span>
          <Select name="period" options={Object.entries(ELAPSED_PERIODS).map(([value, l]) => ({ value, label: l }))} defaultValue={period} className="w-44" />
        </label>
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>
      {capped ? <p className="text-sm text-amber-800">Only the newest {ELAPSED_CAP} requests raised in the period are looked at. Choose a shorter period to see them all.</p> : null}

      {view === "time" ? (
        <>
          <section aria-labelledby="hold-summary">
            <h2 id="hold-summary" className="mb-2 text-sm font-semibold">
              Totals by on-hold status · {rows.length} {rows.length === 1 ? "request" : "requests"} on hold
            </h2>
            <Table head={["On-hold status", "Total time elapsed", "Share", "Holds", "Requests"]} empty="No request raised in the period was put on hold.">
              {summary.map((s) => (
                <tr key={s.status ?? ""}>
                  <Td className="font-medium">{status(s.status)}</Td>
                  <Td className="tabular-nums">{formatWorking(s.minutes)}</Td>
                  <Td className="tabular-nums text-slate-600">{Math.round((s.minutes / total) * 100)}%</Td>
                  <Td className="tabular-nums">{s.holds}</Td>
                  <Td className="tabular-nums">{s.requests}</Td>
                </tr>
              ))}
            </Table>
          </section>
          {rows.length ? (
            <Card className="p-0">
              <section aria-labelledby="hold-requests">
                <h2 id="hold-requests" className="px-4 pt-4 text-sm font-semibold">
                  By request
                </h2>
                <p className="px-4 text-xs text-slate-500">No. of times counts the parts of holds with that group and technician: a hold during which either changed counts once for each.</p>
                <Table head={["Request", "Subject", "On-hold status", "Group under on-hold", "Technician under on-hold", "Total time elapsed", "No. of times"]}>
                  {rows.flatMap((r) =>
                    r.parts.map((p, i) => (
                      <tr key={`${r.id}-${i}`} data-request={r.number}>
                        {i === 0 ? requestCells(r, r.parts.length) : null}
                        <Td>{status(p.status)}</Td>
                        <Td>{group(p.group)}</Td>
                        <Td>{technician(p.technician)}</Td>
                        <Td className="tabular-nums">{formatWorking(p.minutes)}</Td>
                        <Td className="tabular-nums">{p.times}</Td>
                      </tr>
                    )),
                  )}
                </Table>
              </section>
            </Card>
          ) : null}
        </>
      ) : (
        <Card className="p-0">
          <section aria-labelledby="hold-periods">
            <h2 id="hold-periods" className="px-4 pt-4 text-sm font-semibold">
              On-hold time periods · {rows.length} {rows.length === 1 ? "request" : "requests"} on hold
            </h2>
            <Table head={["Request", "Subject", "On-hold status", "From", "To", "Time on hold", "Group", "Technician"]} empty="No request raised in the period was put on hold.">
              {rows.flatMap((r) =>
                r.periods.map((h, i) => (
                  <tr key={`${r.id}-${i}`} data-request={r.number}>
                    {i === 0 ? requestCells(r, r.periods.length) : null}
                    <Td>{status(h.status)}</Td>
                    <Td className="whitespace-nowrap tabular-nums">{formatDateTime(h.from)}</Td>
                    <Td className="whitespace-nowrap tabular-nums">{h.ongoing ? <span className="text-amber-800">Still on hold</span> : formatDateTime(h.to)}</Td>
                    <Td className="tabular-nums">{formatWorking(h.minutes)}</Td>
                    <Td>{group(h.group)}</Td>
                    <Td>{technician(h.technician)}</Td>
                  </tr>
                )),
              )}
            </Table>
          </section>
        </Card>
      )}
    </div>
  );
}
