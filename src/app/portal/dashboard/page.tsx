// Phase 358: the portal's Dashboard tab. The signed-in person's own request figures, read-only:
// tiles that open the requests list filtered the same way, and charts that each sit beside a table.
// Only the requests they are the requester of are counted (see src/lib/portal-dashboard.ts), in the
// wording and with the properties requesters already get on the list and on a request's page.
// Phase 376: the executive views. Someone who may read their department's, their site's or their
// team's requests gets the same figures for those, one view each, chosen above the figures. A view's
// "All requests" opens the list tab of the same name, which shows exactly the requests counted.
import { AlarmClock, CircleCheck, ClipboardCheck, FolderOpen, Hourglass, Layers, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BarChart, ColumnChart, SplitBar } from "@/components/charts";
import { requireUser } from "@/lib/auth/session";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { CLOSED_DAYS, dashboardFilterHref, dashboardVisibility, loadPortalDashboard, MONTHS, ownScope, RESOLVE_DAYS, seesOtherRequests, spanInWords, widerScopes } from "@/lib/portal-dashboard";
import { getSetting } from "@/lib/settings";
import { viewerTimeZone } from "@/lib/time";

/** A figure; with an address, a link to the list of exactly the requests it counts. */
type Tile = { key: string; href?: string; label: string; hint: string; value: number; Icon: LucideIcon };

/** A white card with a title; the chart and its table go inside. */
function Card({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl bg-white p-5 shadow-card">
      <h2 id={id} className="text-[1.0625rem] font-extrabold text-sd-title">
        {title}
      </h2>
      {hint ? <p className="mt-0.5 text-[0.8125rem] text-sd-muted">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** The chart's numbers as a table: what a screen reader reads, and what a phone shows in place of the drawing. */
function FigureTable({ caption, head, rows }: { caption: string; head: [string, string]; rows: { label: string; value: number }[] }) {
  return (
    <table className="mt-3 w-full text-[0.8125rem]">
      <caption className="sr-only">{caption}</caption>
      <thead className="border-b border-sd-border text-left text-[0.75rem] font-semibold text-sd-muted">
        <tr>
          <th scope="col" className="py-1.5 pr-3">
            {head[0]}
          </th>
          <th scope="col" className="py-1.5 text-right">
            {head[1]}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-sd-border">
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row" className="py-1.5 pr-3 text-left font-medium text-sd-text">
              {r.label}
            </th>
            <td className="py-1.5 text-right tabular-nums text-sd-title">{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function PortalDashboardPage({ searchParams }: PageProps<"/portal/dashboard">) {
  const user = await requireUser();
  const sp = await searchParams;
  const [portal, visible, wider, pending] = await Promise.all([getSetting("portal"), dashboardVisibility(), widerScopes(user.id), pendingApprovalCount(user.id)]);
  // An unknown or unavailable view reads as the person's own.
  const scope = wider.find((w) => w.view === sp.view) ?? ownScope(user.id);
  const own = scope.view === "mine";
  const [data, others] = await Promise.all([
    loadPortalDashboard(scope, { zone: viewerTimeZone(), due: visible.due, category: visible.category }),
    own ? seesOtherRequests(user.id, wider.length > 0) : false,
  ]);
  const tabs = new Set(portal.navTabs);
  // As the tab row does: approvals show to people who have the tab, and to anyone something waits on.
  const approvals: Tile[] =
    tabs.has("approvals") || pending > 0 ? [{ key: "approvals", href: "/approvals", label: "Approvals waiting on me", hint: "Opens My approvals", value: pending, Icon: ClipboardCheck }] : [];
  const tiles: Tile[] = own
    ? data.total
      ? [
          { key: "mine", href: dashboardFilterHref("mine"), label: "My open requests", hint: "Not completed yet", value: data.open, Icon: FolderOpen },
          { key: "waiting", href: dashboardFilterHref("waiting"), label: "Waiting on me", hint: "Resolved: please confirm", value: data.waiting, Icon: Hourglass },
          ...(data.overdue !== null ? [{ key: "overdue", href: dashboardFilterHref("overdue"), label: "Overdue", hint: "Open and past the due date", value: data.overdue, Icon: AlarmClock }] : []),
          { key: "closed30", href: dashboardFilterHref("closed30"), label: `Closed in the last ${CLOSED_DAYS} days`, hint: "Completed or cancelled", value: data.closed30, Icon: CircleCheck },
          ...approvals,
        ]
      : approvals
    : // The wider list tabs take no filter, so only the whole of them is a link.
      [
        { key: "all", href: `/portal/requests?tab=${scope.tab}`, label: "All requests", hint: "Open and closed; opens the list", value: data.total, Icon: Layers },
        { key: "open", label: "Open", hint: "Not completed yet", value: data.open, Icon: FolderOpen },
        { key: "waiting", label: "Waiting for confirmation", hint: "Resolved, waiting for the requester", value: data.waiting, Icon: Hourglass },
        ...(data.overdue !== null ? [{ key: "overdue", label: "Overdue", hint: "Open and past the due date", value: data.overdue, Icon: AlarmClock }] : []),
        { key: "closed30", label: `Closed in the last ${CLOSED_DAYS} days`, hint: "Completed or cancelled", value: data.closed30, Icon: CircleCheck },
      ];
  const raised = data.months.reduce((n, m) => n + m.value, 0);
  const views = wider.length ? [ownScope(user.id), ...wider] : [];
  const these = own ? "My requests" : "Requests";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[1.5rem] font-extrabold tracking-[-0.02em] text-sd-title">{scope.label}</h1>
        <p className="mt-1 text-[0.875rem] text-sd-muted">
          {!own ? (
            <>
              The requests under{" "}
              <Link href={`/portal/requests?tab=${scope.tab}`} className="font-semibold text-indigo-700 hover:underline">
                Requests › {scope.label}
              </Link>
              , open and closed. Your own are on My dashboard.
            </>
          ) : others ? (
            <>
              Only the requests raised for you are counted here. The others you can see are under{" "}
              <Link href="/portal/requests" className="font-semibold text-indigo-700 hover:underline">
                Requests
              </Link>
              .
            </>
          ) : (
            "Your own requests at a glance."
          )}
        </p>
      </div>

      {views.length ? (
        <nav aria-label="Dashboard view" className="flex flex-wrap gap-2">
          {views.map((v) => (
            <Link
              key={v.view}
              href={v.view === "mine" ? "/portal/dashboard" : `/portal/dashboard?view=${v.view}`}
              aria-current={v.view === scope.view ? "page" : undefined}
              className={
                v.view === scope.view
                  ? "rounded-full bg-indigo-600 px-3 py-1.5 text-[0.8125rem] font-bold text-white"
                  : "rounded-full bg-white px-3 py-1.5 text-[0.8125rem] font-semibold text-sd-muted shadow-card hover:text-indigo-700"
              }
            >
              {v.label}
            </Link>
          ))}
        </nav>
      ) : null}

      {tiles.length ? (
        <ul aria-label={own ? "My figures" : `Figures: ${scope.label}`} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {tiles.map((t) => {
            const body = (
              <>
                <span className="flex items-center gap-2 text-[0.8125rem] font-bold text-sd-title group-hover:text-indigo-700">
                  <t.Icon aria-hidden className="h-4 w-4 shrink-0 text-indigo-600" strokeWidth={2} />
                  {t.label}
                </span>
                <span className="text-[1.875rem] font-extrabold leading-none tracking-[-0.02em] tabular-nums text-sd-title">{t.value}</span>
                <span className="text-[0.75rem] text-sd-muted">{t.hint}</span>
              </>
            );
            return (
              <li key={t.key} className="min-w-0">
                {t.href ? (
                  <Link href={t.href} className="group flex h-full min-w-0 flex-col gap-1 rounded-xl bg-white p-4 shadow-card transition-transform hover:-translate-y-0.5">
                    {body}
                  </Link>
                ) : (
                  <div className="flex h-full min-w-0 flex-col gap-1 rounded-xl bg-white p-4 shadow-card">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      {data.total === 0 && !own ? (
        <section aria-label="No requests yet" className="rounded-xl bg-white px-5 py-10 text-center shadow-card">
          <p className="text-[1.0625rem] font-extrabold text-sd-title">No requests here yet.</p>
          <p className="mt-1 text-[0.875rem] text-sd-muted">Once there are, their figures and charts show here.</p>
        </section>
      ) : data.total === 0 ? (
        <section aria-label="No requests yet" className="rounded-xl bg-white px-5 py-10 text-center shadow-card">
          <p className="text-[1.0625rem] font-extrabold text-sd-title">You have not raised any requests yet.</p>
          <p className="mt-1 text-[0.875rem] text-sd-muted">Once you do, your figures and charts show here.</p>
          {tabs.has("catalog") ? (
            <Link href="/portal/catalog" className="mt-4 inline-flex h-10 items-center rounded-[0.75rem] bg-indigo-600 px-4 text-[0.875rem] font-bold text-white hover:bg-indigo-700">
              Raise a request
            </Link>
          ) : null}
        </section>
      ) : (
        // Two columns of cards on a wide screen; one after the other on a narrow one.
        <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
          <div className="min-w-0 space-y-5">
            <Card id="dash-status" title={`${these} by status`} hint={`${data.total} ${data.total === 1 ? "request" : "requests"} in all, open and closed`}>
              {/* The legend under the bar names every status with its count and share. */}
              <SplitBar parts={data.statuses} label={`${these} by status`} />
            </Card>

            {data.resolve ? (
              <Card id="dash-resolve" title="Average time to resolve" hint={`From raised to resolved, for ${own ? "your" : "these"} requests closed in the last ${RESOLVE_DAYS} days`}>
                <p className="text-[1.875rem] font-extrabold leading-tight tracking-[-0.02em] text-sd-title">{spanInWords(data.resolve.minutes)}</p>
                <p className="mt-1 text-[0.8125rem] text-sd-muted">
                  Across {data.resolve.requests} {data.resolve.requests === 1 ? "request" : "requests"}.
                </p>
              </Card>
            ) : null}

            {data.categories ? (
              <Card id="dash-categories" title={`${these} by category`} hint={own ? "The categories you raise most" : "The categories raised most"}>
                <div className="hidden sm:block">
                  <BarChart items={data.categories.map((c) => ({ label: c.label, value: c.value, display: String(c.value) }))} valueLabel={`${these} by category`} />
                </div>
                <FigureTable caption={`${these} by category`} head={["Category", "Requests"]} rows={data.categories} />
              </Card>
            ) : null}
          </div>
          <div className="min-w-0 space-y-5">
            <Card id="dash-months" title="Raised per month" hint={`${raised} in the last ${MONTHS} months`}>
              {/* On a phone the drawing would be too small to read; the table says the same. */}
              <div className="hidden sm:block">
                <ColumnChart buckets={data.months.map((m) => ({ label: m.label, value: m.value }))} valueLabel="Requests raised per month" />
              </div>
              <FigureTable caption="Requests raised per month" head={["Month", "Requests"]} rows={data.months.map((m) => ({ label: m.long, value: m.value }))} />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
