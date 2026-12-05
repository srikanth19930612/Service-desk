import { X } from "lucide-react";
import Link from "next/link";
import { ListScreen, ModuleIcon, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { CustomViewBuilder } from "@/components/custom-view-builder";
import { CustomViewList } from "@/components/custom-view-list";
import { Badge, Table, Td } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { departmentOnlyWhere, loadPortalProfile, ownTabWhere, parseSummaryFilter, portalStatus, reporteeOnlyWhere, SUMMARY_FILTERS, visibleTemplates } from "@/lib/portal";
import { portalViewState } from "@/lib/portal-views";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { pageNumber, recordNumber } from "@/lib/record-number";
import { deletePortalViewAction, savePortalViewAction } from "./view-actions";

const PAGE_SIZE = 20;

type Tab = "open" | "closed" | "department" | "team" | "shared" | "editor";

const VIEW: Record<Tab, string> = {
  open: "My open requests",
  closed: "My closed requests",
  department: "My department's requests",
  team: "My team's requests",
  shared: "Shared with me",
  editor: "Waiting for my update",
};

const EMPTY: Record<Tab, string> = {
  open: "You have no open requests.",
  closed: "No closed requests yet.",
  department: "No other requests from your department.",
  team: "No requests from the people who report to you.",
  shared: "Nothing is shared with you.",
  editor: "No request waits for your update.",
};

export default async function MyRequestsPage({ searchParams }: PageProps<"/portal/requests">) {
  const user = await requireUser();
  const sp = await searchParams;
  const department = await departmentOnlyWhere(user.id);
  // Phase 339: a manager allowed to see their direct reports' requests gets them as a view.
  const team = await reporteeOnlyWhere(user.id);
  const sharedWhere = { isDeleted: false, shares: { some: { userId: user.id } } };
  const sharedCount = await db.request.count({ where: sharedWhere });
  // Requests the person was named to fill in details for, while they wait for it.
  const editorWhere: Prisma.RequestWhereInput = { isDeleted: false, editorId: user.id, editorWaitingSince: { not: null }, status: { statusType: { not: "COMPLETED" } } };
  const editorCount = await db.request.count({ where: editorWhere });
  const tab: Tab =
    sp.tab === "closed" ? "closed" : sp.tab === "department" && department ? "department" : sp.tab === "team" && team ? "team" : sp.tab === "shared" && sharedCount ? "shared" : sp.tab === "editor" && editorCount ? "editor" : "open";
  const page = pageNumber(sp.page);
  // A cell of the home page's summary narrows the open or closed tab it belongs to.
  const asked = parseSummaryFilter(sp.filter);
  const filter = asked && SUMMARY_FILTERS[asked].tab === tab ? asked : null;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 200) : "";
  // Phase 340: the person's own custom views (or conditions applied from the builder without
  // saving), always inside what they may read.
  const cvs = await portalViewState(user.id, sp);
  const custom = cvs.active && cvs.where !== null;
  // Department and team requests are read-only for everyone but their requester (see the detail page).
  const tabWhere: Prisma.RequestWhereInput =
    custom && cvs.where
      ? cvs.where
      : tab === "department" && department
        ? department
        : tab === "team" && team
          ? team
          : tab === "shared"
            ? sharedWhere
            : tab === "editor"
              ? editorWhere
              : ownTabWhere(user.id, tab === "closed" ? "closed" : "open", filter);
  // A search matches the subject, or the number with or without its prefix ("INC-12" or "12").
  const n = recordNumber(q);
  const where: Prisma.RequestWhereInput = q ? { AND: [tabWhere, { OR: [{ subject: { contains: q, mode: "insensitive" } }, ...(n ? [{ number: n }] : [])] }] } : tabWhere;
  const [settings, total, requests, templates] = await Promise.all([
    getSetting("requests"),
    db.request.count({ where }),
    db.request.findMany({
      where,
      orderBy: { lastActivityAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { status: true, technician: { select: { name: true } }, requester: { select: { name: true } } },
    }),
    loadPortalProfile(user.id).then(visibleTemplates),
  ]);
  const showRequester = custom || tab === "department" || tab === "team" || tab === "shared" || tab === "editor";
  const tabs: Tab[] = ["open", "closed", ...(department ? (["department"] as const) : []), ...(team ? (["team"] as const) : []), ...(sharedCount ? (["shared"] as const) : []), ...(editorCount ? (["editor"] as const) : [])];
  const hrefFor = (p: number) => {
    const params = new URLSearchParams(custom ? cvs.keep : { tab });
    if (filter && !custom) params.set("filter", filter);
    if (q) params.set("q", q);
    if (p > 1) params.set("page", String(p));
    return `/portal/requests?${params}`;
  };
  const filterLabel = filter && !custom ? SUMMARY_FILTERS[filter].label : "";
  const viewHref = (id: string, edit?: boolean) => `/portal/requests?saved=${encodeURIComponent(id)}${edit ? "&edit=1" : ""}`;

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
            title={custom ? (cvs.saved?.name ?? "Custom view") : VIEW[tab]}
            label="Request views"
            current={custom ? undefined : tab}
            views={tabs.map((t) => ({ key: t, label: VIEW[t], href: `/portal/requests?tab=${t}` }))}
            saved={<CustomViewList views={cvs.views} current={cvs.saved?.id} hrefFor={viewHref} deleteAction={(id) => deletePortalViewAction.bind(null, id)} />}
          />
          <CustomViewBuilder
            key={`${JSON.stringify(cvs.keep)}${cvs.editing ? "-edit" : ""}`}
            basePath="/portal/requests"
            privateOnly
            fields={cvs.fields}
            initial={{ name: cvs.editing ? (cvs.saved?.name ?? "") : "", criteria: cvs.criteria ?? { match: "all", conditions: [] }, isPublic: false }}
            keep={{}}
            action={savePortalViewAction.bind(null, cvs.editing ? (cvs.saved?.id ?? null) : null)}
            open={cvs.editing}
            editing={cvs.editing}
          />
        </div>
      }
      filter={<ToolbarSearch label="Search my requests" value={q} keep={custom ? cvs.keep : { tab, filter: filter ?? "" }} />}
      right={
        filterLabel ? (
          <span className="inline-flex h-[1.6667rem] items-center gap-1 rounded border border-sd-input px-2 text-[0.8rem] text-sd-text">
            {filterLabel}
            <Link href={`/portal/requests?tab=${tab}`} aria-label={`Clear the ${filterLabel} filter`} className="text-slate-500 hover:text-indigo-700">
              <X className="h-3 w-3" aria-hidden />
            </Link>
          </span>
        ) : null
      }
      toolbar={
        <NewSplitButton href="/portal/catalog" label="Raise a request" templates={templates.map((t) => ({ id: t.id, name: t.name }))} templateHref={(id) => `/portal/new/${id}`} />
      }
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={hrefFor} />}
    >
      <Table
        flush
        head={[
          // The cells below start at the page's edge padding; the heading lines up with them.
          <span key="id" className="pl-1.5 md:pl-3.5">
            ID
          </span>,
          "Subject",
          ...(showRequester ? ["Requester"] : []),
          "Technician",
          "Status",
          "Created",
        ]}
        empty={custom ? "No requests match this view." : EMPTY[tab]}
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
            {showRequester ? <Td>{r.requester.name}</Td> : null}
            <Td>{r.technician ? r.technician.name : <span className="text-sd-muted">Unassigned</span>}</Td>
            <Td>
              <Badge shape="flag" color={r.status.color}>
                {portalStatus(r.status)}
              </Badge>
            </Td>
            <Td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
