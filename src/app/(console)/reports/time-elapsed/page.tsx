import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Card, PageHeader, Select, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import {
  ELAPSED_BY,
  ELAPSED_CAP,
  ELAPSED_NONE,
  ELAPSED_PERIODS,
  ELAPSED_VIEWS,
  isElapsedBy,
  isElapsedPeriod,
  isElapsedView,
  timeChangesReport,
  timeElapsedReport,
  type ElapsedBy,
  type ElapsedPeriod,
} from "@/lib/reports/time-elapsed-report";
import type { ScopedUser } from "@/lib/requests/scope";
import { formatWorking } from "@/lib/requests/time-elapsed";
import { formatDateTime } from "@/lib/time";

/**
 * Phase 247: the reference's "Total Time Elapsed under each Status / Group / Technician": for the
 * requests raised in a period, the working time each spent at each value, and the totals. Phase 271:
 * its "Time Elapsed by Changes in Status / Group / Technician": each of those stays one by one.
 */
export default async function TimeElapsedReportPage({ searchParams }: PageProps<"/reports/time-elapsed">) {
  const user = await requireUser();
  if (!can(user, "reports", "view") || !can(user, "requests", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const by = isElapsedBy(sp.by) ? sp.by : "status";
  const period = isElapsedPeriod(sp.period) ? sp.period : "last30";
  const view = isElapsedView(sp.view) ? sp.view : "totals";
  const label = ELAPSED_BY[by];

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: "/reports", label: "Reports" }}
        title={`${ELAPSED_VIEWS[view]} ${label.toLowerCase()}`}
        description={
          view === "totals"
            ? "For the requests raised in the period: the time each spent at each value, worked out from its history in the working hours of its site, as on a request's Time elapsed analysis. Group and technician times leave out time on hold."
            : "For the requests raised in the period: each change one by one, from when it was made to the next, with its working time and who made it, worked out from the request's history in the working hours of its site. Group and technician times leave out time on hold, so each value's rows add up to its total."
        }
      />
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Report</span>
          <Select name="view" options={Object.entries(ELAPSED_VIEWS).map(([value, l]) => ({ value, label: `${l} …` }))} defaultValue={view} className="w-64" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Status, group or technician</span>
          <Select name="by" options={Object.entries(ELAPSED_BY).map(([value, l]) => ({ value, label: l }))} defaultValue={by} className="w-44" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-slate-600">Requests raised</span>
          <Select name="period" options={Object.entries(ELAPSED_PERIODS).map(([value, l]) => ({ value, label: l }))} defaultValue={period} className="w-44" />
        </label>
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>
      {view === "totals" ? <Totals user={user} by={by} period={period} /> : <Changes user={user} by={by} period={period} />}
    </div>
  );
}

const capNote = <p className="text-sm text-amber-800">Only the newest {ELAPSED_CAP} requests raised in the period are counted. Choose a shorter period to see them all.</p>;

const requestCells = (r: { number: number; ref: string; subject: string }, span: number) => (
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

/** Phase 247: the time at each value, with the totals across the requests. */
async function Totals({ user, by, period }: { user: ScopedUser; by: ElapsedBy; period: ElapsedPeriod }) {
  const { rows, summary, capped } = await timeElapsedReport(user, by, period);
  const label = ELAPSED_BY[by];
  const none = ELAPSED_NONE[by];
  const total = summary.reduce((n, s) => n + s.minutes, 0) || 1;
  return (
    <>
      {capped ? capNote : null}
      <section aria-labelledby="elapsed-summary">
        <h2 id="elapsed-summary" className="mb-2 text-sm font-semibold">
          Totals by {label.toLowerCase()} · {rows.length} {rows.length === 1 ? "request" : "requests"}
        </h2>
        <Table head={[label, "Total time elapsed", "Share", "No. of times", "Requests"]} empty="No requests were raised in the period.">
          {summary.map((s) => (
            <tr key={s.value ?? ""}>
              <Td className="font-medium">{s.value ?? none}</Td>
              <Td className="tabular-nums">{formatWorking(s.minutes)}</Td>
              <Td className="tabular-nums text-slate-600">{Math.round((s.minutes / total) * 100)}%</Td>
              <Td className="tabular-nums">{s.visits}</Td>
              <Td className="tabular-nums">{s.requests}</Td>
            </tr>
          ))}
        </Table>
      </section>

      {rows.length ? (
        <Card className="p-0">
          <section aria-labelledby="elapsed-requests">
            <h2 id="elapsed-requests" className="px-4 pt-4 text-sm font-semibold">
              By request
            </h2>
            <Table head={["Request", "Subject", label, "Total time elapsed", "No. of times"]}>
              {rows.flatMap((r) =>
                r.values.map((v, i) => (
                  <tr key={`${r.id}-${v.value ?? ""}`} data-request={r.number}>
                    {i === 0 ? requestCells(r, r.values.length) : null}
                    <Td>
                      {v.value ?? none}
                      {v.current ? <span className="ml-2 text-xs text-slate-500">(now)</span> : null}
                    </Td>
                    <Td className="tabular-nums">{formatWorking(v.minutes)}</Td>
                    <Td className="tabular-nums">{v.visits}</Td>
                  </tr>
                )),
              )}
            </Table>
          </section>
        </Card>
      ) : null}
    </>
  );
}

/** Phase 271: each change one by one, from when it was made to the next. */
async function Changes({ user, by, period }: { user: ScopedUser; by: ElapsedBy; period: ElapsedPeriod }) {
  const { rows, capped, changes } = await timeChangesReport(user, by, period);
  const label = ELAPSED_BY[by];
  const none = ELAPSED_NONE[by];
  return (
    <>
      {capped ? capNote : null}
      <Card className="p-0">
        <section aria-labelledby="elapsed-changes">
          <h2 id="elapsed-changes" className="px-4 pt-4 text-sm font-semibold">
            Changes in {label.toLowerCase()} · {rows.length} {rows.length === 1 ? "request" : "requests"}, {changes} {changes === 1 ? "stay" : "stays"}
          </h2>
          <p className="px-4 text-xs text-slate-500">Each request&apos;s first row is the value it was raised with; the others begin with the change that set them.</p>
          <Table head={["Request", "Subject", label, "From", "To", "Time elapsed", "Changed by"]} empty="No requests were raised in the period.">
            {rows.flatMap((r) =>
              r.changes.map((c, i) => (
                <tr key={`${r.id}-${i}`} data-request={r.number}>
                  {i === 0 ? requestCells(r, r.changes.length) : null}
                  <Td>{c.value ?? none}</Td>
                  <Td className="whitespace-nowrap tabular-nums">{formatDateTime(c.from)}</Td>
                  <Td className="whitespace-nowrap tabular-nums">{c.ongoing ? <span className="text-amber-800">Still now</span> : c.ended ? "—" : formatDateTime(c.to)}</Td>
                  <Td className="tabular-nums">{c.ended ? "—" : formatWorking(c.minutes)}</Td>
                  <Td>
                    {c.by}
                    {c.first ? <span className="ml-1 text-xs text-slate-500">(raised)</span> : null}
                  </Td>
                </tr>
              )),
            )}
          </Table>
        </section>
      </Card>
    </>
  );
}
