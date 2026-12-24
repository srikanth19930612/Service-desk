import { X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CountBox, ListScreen, ModuleIcon, NewSplitButton, Paging, rowTitleLink, SortHead, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { CustomViewBuilder } from "@/components/custom-view-builder";
import { CustomViewList } from "@/components/custom-view-list";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { DensitySwitch } from "@/components/density-switch";
import { TableSettings } from "@/components/table-settings";
import { Badge, Table, Td } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listDensityFor } from "@/lib/list-refresh-store";
import { pageSizeOf } from "@/lib/list-table";
import { colleagueRequests, loadPortalProfile, ownTabWhere, parseSummaryFilter, portalStatus, reporteeOnlyWhere, SUMMARY_FILTERS, visibleTemplates } from "@/lib/portal";
import { DASHBOARD_FILTERS, dashboardFilterWhere, dashboardVisibility, parseDashboardFilter } from "@/lib/portal-dashboard";
import { WIDER_VIEW } from "@/lib/portal-view-scope";
import { headSort, headWay, isPortalSort, PORTAL_PAGE_SIZE, PORTAL_PAGE_SIZES, PORTAL_REQUEST_LIST, portalListKeep, portalSortOf, portalSortsFor } from "@/lib/portal-request-list";
import { portalListColumns, portalRequestRows, type PortalListRow } from "@/lib/portal-request-list-store";
import { portalViewState } from "@/lib/portal-views";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { pageNumber, recordNumber } from "@/lib/record-number";
import { savePortalColumnsAction } from "./list-actions";
import { deletePortalViewAction, savePortalViewAction } from "./view-actions";

/** An approval's state, in the requester's words (as on the request's page). */
const APPROVAL: Record<string, string> = { PENDING: "Waiting", APPROVED: "Approved", REJECTED: "Rejected" };
const dash = <span className="text-slate-400">—</span>;
/** The columns that hold a date and time, kept on one line. */
const DATE_COLUMNS = new Set(["createdAt", "lastActivityAt", "dueBy", "responseDueBy", "respondedAt", "resolvedAt", "closedAt"]);

/** "department" and "site" are the one view of the colleagues' requests, keyed by what the person's scope goes by. */
type Tab = "open" | "closed" | "department" | "site" | "team" | "shared" | "editor";
type FixedTab = Exclude<Tab, "department" | "site">;

const VIEW: Record<FixedTab, string> = {
  open: "My open requests",
  closed: "My closed requests",
  team: "My team's requests",
  shared: "Shared with me",
  editor: "Waiting for my update",
};

const EMPTY: Record<FixedTab, string> = {
  open: "You have no open requests.",
  closed: "No closed requests yet.",
  team: "No requests from the people who report to you.",
  shared: "Nothing is shared with you.",
  editor: "No request waits for your update.",
};

export default async function MyRequestsPage({ searchParams }: PageProps<"/portal/requests">) {
  const user = await requireUser();
  const sp = await searchParams;
  // Phase 357: the colleagues' requests the person's scope adds (their department's or their
  // site's), named after that scope: someone with the site scope gets "My site's requests".
  const colleagues = await colleagueRequests(user.id);
  const colleaguesView = colleagues ? WIDER_VIEW[colleagues.scope] : null;
  // Phase 339: a manager allowed to see their direct reports' requests gets them as a view.
  const team = await reporteeOnlyWhere(user.id);
  const sharedWhere = { isDeleted: false, shares: { some: { userId: user.id } } };
  const sharedCount = await db.request.count({ where: sharedWhere });
  // Requests the person was named to fill in details for, while they wait for it.
  const editorWhere: Prisma.RequestWhereInput = { isDeleted: false, editorId: user.id, editorWaitingSince: { not: null }, status: { statusType: { not: "COMPLETED" } } };
  const editorCount = await db.request.count({ where: editorWhere });
  const tab: Tab =
    sp.tab === "closed" ? "closed" : colleaguesView && sp.tab === colleaguesView.tab ? colleaguesView.tab : sp.tab === "team" && team ? "team" : sp.tab === "shared" && sharedCount ? "shared" : sp.tab === "editor" && editorCount ? "editor" : "open";
  const viewLabel = (t: Tab) => (t === "department" || t === "site" ? (colleaguesView?.label ?? "") : VIEW[t]);
  const page = pageNumber(sp.page);
  // A cell of the home page's summary narrows the open or closed tab it belongs to.
  const asked = parseSummaryFilter(sp.filter);
  const filter = asked && SUMMARY_FILTERS[asked].tab === tab ? asked : null;
  // Phase 358: so does a tile of the Dashboard tab. Its requests are the ones the person is the
  // requester of, and "Overdue" is taken only where requesters are shown a due date.
  const askedTile = parseDashboardFilter(sp.filter);
  const tile = askedTile && DASHBOARD_FILTERS[askedTile].tab === tab && (askedTile !== "overdue" || (await dashboardVisibility()).due) ? askedTile : null;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 200) : "";
  // Phase 340: the person's own custom views (or conditions applied from the builder without
  // saving), always inside what they may read.
  const cvs = await portalViewState(user.id, sp);
  const custom = cvs.active && cvs.where !== null;
  // Colleagues' and team requests are read-only for everyone but their requester (see the detail page).
  const tabWhere: Prisma.RequestWhereInput =
    custom && cvs.where
      ? cvs.where
      : (tab === "department" || tab === "site") && colleagues
        ? colleagues.where
        : tab === "team" && team
          ? team
          : tab === "shared"
            ? sharedWhere
            : tab === "editor"
              ? editorWhere
              : tile
                ? { AND: [ownTabWhere(user.id, DASHBOARD_FILTERS[tile].tab), dashboardFilterWhere(tile, user.id, new Date())] }
                : ownTabWhere(user.id, tab === "closed" ? "closed" : "open", filter);
  // A search matches the subject, or the number with or without its prefix ("INC-12" or "12").
  const n = recordNumber(q);
  const where: Prisma.RequestWhereInput = q ? { AND: [tabWhere, { OR: [{ subject: { contains: q, mode: "insensitive" } }, ...(n ? [{ number: n }] : [])] }] } : tabWhere;
  // Phase 356: the person's own columns and density, and the sort and rows per page of the address.
  // A sort is taken only for a column this person is offered; anything else is the list's own order.
  const [prefs, density] = await Promise.all([portalListColumns(user.id), listDensityFor(user.id, PORTAL_REQUEST_LIST)]);
  const sorts = portalSortsFor(prefs.offered);
  const { sort, dir } = portalSortOf(sorts, sp.sort, sp.dir);
  const size = pageSizeOf(sp.size, PORTAL_PAGE_SIZE, PORTAL_PAGE_SIZES);
  // Until the person chooses their columns the list is as it was: the requester only in the views
  // that hold other people's requests. Their own choice shows in every view.
  const showRequester = custom || tab === "department" || tab === "site" || tab === "team" || tab === "shared" || tab === "editor";
  const columns = prefs.chosen ? prefs.shown : prefs.shown.filter((c) => c.key !== "requester" || showRequester);
  const [settings, portal, { total, rows: requests }, templates] = await Promise.all([
    getSetting("requests"),
    getSetting("portal"),
    portalRequestRows({ where, sort, dir, page, size, columns: columns.map((c) => c.key) }),
    loadPortalProfile(user.id).then(visibleTemplates),
  ]);
  const tabs: Tab[] = ["open", "closed", ...(colleaguesView ? [colleaguesView.tab] : []), ...(team ? (["team"] as const) : []), ...(sharedCount ? (["shared"] as const) : []), ...(editorCount ? (["editor"] as const) : [])];
  // The sort and rows per page ride along on every link of the list: paging, search, the views.
  const listKeep = portalListKeep(sort, dir, size);
  const viewKeep: Record<string, string> = custom ? cvs.keep : { tab, ...(filter ? { filter } : tile ? { filter: tile } : {}) };
  const hrefFor = (p: number) => {
    const params = new URLSearchParams({ ...viewKeep, ...(q ? { q } : {}), ...listKeep });
    if (p > 1) params.set("page", String(p));
    return `/portal/requests?${params}`;
  };
  /** A column's head: a link that sorts by it (the other way when it sorts already), back on the first page. */
  const head = (key: string, label: string) => {
    if (!isPortalSort(key) || !Object.hasOwn(sorts, key)) return label;
    const next = headSort(key, { sort, dir });
    const way = headWay(key, { sort, dir });
    const href = `/portal/requests?${new URLSearchParams({ ...viewKeep, ...(q ? { q } : {}), ...portalListKeep(next.sort, next.dir, size) })}`;
    return <SortHead key={key} label={label} href={href} arrow={way === "desc" ? "down" : way === "asc" ? "up" : null} />;
  };
  // `aria-sort` on the one head that sorts the rows now, by its place among the heads.
  const sorted: Record<number, "ascending" | "descending"> = {};
  ["id", "subject", ...columns.map((c) => c.key)].forEach((k, i) => {
    const way = headWay(k, { sort, dir });
    if (way) sorted[i] = way === "asc" ? "ascending" : "descending";
  });
  const filterLabel = custom ? "" : filter ? SUMMARY_FILTERS[filter].label : tile ? DASHBOARD_FILTERS[tile].label : "";
  const viewHref = (id: string, edit?: boolean) => `/portal/requests?${new URLSearchParams({ saved: id, ...(edit ? { edit: "1" } : {}), ...listKeep })}`;
  /** A cell of a chosen column: what the request's own page shows for that property. */
  const cell = (key: string, r: PortalListRow): ReactNode => {
    switch (key) {
      case "requester":
        return r.requester.name;
      case "technician":
        return r.technician ? r.technician.name : <span className="text-sd-muted">Unassigned</span>;
      case "status":
        return (
          <Badge shape="flag" color={r.status.color}>
            {portalStatus(r.status)}
          </Badge>
        );
      case "kind":
        return r.kind === "INCIDENT" ? "Incident" : "Service request";
      case "createdAt":
        return formatDateTime(r.createdAt);
      case "lastActivityAt":
        return formatDateTime(r.lastActivityAt);
      case "dueBy":
        return formatDateTime(r.resolutionDueAt);
      case "responseDueBy":
        return formatDateTime(r.responseDueAt);
      case "respondedAt":
        return formatDateTime(r.firstRespondedAt);
      case "resolvedAt":
        return formatDateTime(r.resolvedAt);
      case "closedAt":
        return formatDateTime(r.closedAt);
      // As on the request's page: only on one's own request, and only where requesters see approvals.
      case "approvalStatus":
        return (r.requesterId === user.id || r.createdById === user.id) && portal.showApprovals && r.approvalStatus !== "NOT_CONFIGURED" ? APPROVAL[r.approvalStatus] : dash;
      case "attachments":
        return <CountBox>{r._count?.attachments ?? 0}</CountBox>;
      default:
        return (r as unknown as Record<string, { name: string } | null | undefined>)[key]?.name ?? dash;
    }
  };

  return (
    <ListScreen
      above={
        cvs.missing || cvs.dropped ? (
          <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-[0.8667rem] text-amber-900">
            {cvs.missing
              ? "That view is gone. Showing your open requests."
              : `${cvs.dropped === 1 ? "One condition of this view no longer applies and is" : `${cvs.dropped} conditions of this view no longer apply and are`} left out.`}
          </p>
        ) : undefined
      }
      selector={
        <div className="flex items-center gap-1">
          <ViewSelector
            title={custom ? (cvs.saved?.name ?? "Custom view") : viewLabel(tab)}
            label="Request views"
            current={custom ? undefined : tab}
            views={tabs.map((t) => ({ key: t, label: viewLabel(t), href: `/portal/requests?${new URLSearchParams({ tab: t, ...listKeep })}` }))}
            saved={<CustomViewList views={cvs.views} current={cvs.saved?.id} hrefFor={viewHref} deleteAction={(id) => deletePortalViewAction.bind(null, id)} />}
          />
          <CustomViewBuilder
            key={`${JSON.stringify(cvs.keep)}${cvs.editing ? "-edit" : ""}`}
            basePath="/portal/requests"
            privateOnly
            fields={cvs.fields}
            initial={{ name: cvs.editing ? (cvs.saved?.name ?? "") : "", criteria: cvs.criteria ?? { match: "all", conditions: [] }, isPublic: false }}
            keep={listKeep}
            action={savePortalViewAction.bind(null, cvs.editing ? (cvs.saved?.id ?? null) : null)}
            open={cvs.editing}
            editing={cvs.editing}
          />
        </div>
      }
      filter={<ToolbarSearch label="Search my requests" value={q} keep={{ ...viewKeep, ...listKeep }} />}
      right={
        <>
          {filterLabel ? (
            <span className="inline-flex h-[1.6667rem] items-center gap-1 rounded border border-sd-input px-2 text-[0.8rem] text-sd-text">
              {filterLabel}
              <Link href={`/portal/requests?${new URLSearchParams({ tab, ...listKeep })}`} aria-label={`Clear the ${filterLabel} filter`} className="text-slate-500 hover:text-indigo-700">
                <X className="h-3 w-3" aria-hidden />
              </Link>
            </span>
          ) : null}
          {/* Phase 428: on a phone the rows are cards, which have no spacing to choose. */}
          <DensitySwitch list={PORTAL_REQUEST_LIST} density={density} className="max-sm:hidden" />
        </>
      }
      toolbar={
        <NewSplitButton href="/portal/catalog" label="Raise a request" templates={templates.map((t) => ({ id: t.id, name: t.name }))} templateHref={(id) => `/portal/new/${id}`} />
      }
      paging={<Paging total={total} page={page} size={size} hrefFor={hrefFor} />}
      tools={
        <>
          <ListColumnsMenu list={PORTAL_REQUEST_LIST} shown={columns} extra={prefs.extra} action={savePortalColumnsAction} align="right" />
          <TableSettings
            action="/portal/requests"
            sorts={sorts}
            sort={sort}
            dir={dir}
            size={size}
            sizes={PORTAL_PAGE_SIZES}
            defaultSize={PORTAL_PAGE_SIZE}
            keep={{ ...viewKeep, q }}
            defaultOrder="Last updated (newest first)"
            density={density}
            densityList={PORTAL_REQUEST_LIST}
          />
        </>
      }
    >
      <Table
        flush
        compact={density === "compact"}
        sorted={sorted}
        head={[
          // The cells below start at the page's edge padding; the heading lines up with them.
          <span key="id" className="pl-1.5 md:pl-3.5">
            {head("id", "ID")}
          </span>,
          head("subject", "Subject"),
          ...columns.map((c) => head(c.key, c.label)),
        ]}
        empty={custom ? "No requests match this view." : tab === "department" || tab === "site" ? (colleaguesView?.empty ?? "") : EMPTY[tab]}
      >
        {requests.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap pl-4 text-sd-ref md:pl-6">{formatRef(r, settings)}</Td>
            <Td>
              <div className="flex items-start gap-2">
                <ModuleIcon module={r.kind === "INCIDENT" ? "incident" : "service"} />
                <Link href={`/portal/requests/${r.number}`} className={rowTitleLink}>
                  {r.subject}
                </Link>
              </div>
            </Td>
            {columns.map((c) => (
              <Td key={c.key} className={DATE_COLUMNS.has(c.key) ? "whitespace-nowrap" : undefined}>
                {cell(c.key, r)}
              </Td>
            ))}
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
