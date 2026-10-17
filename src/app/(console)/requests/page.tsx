import Link from "next/link";
import { redirect } from "next/navigation";
import { ButtonLink, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadRequestOptions } from "@/lib/requests/options";
import { buildListWhere, isOverdueNow, LIST_INCLUDE, parseListParams, SORTS, VIEWS, type ListParams } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { RequestTable, type RequestRow } from "./request-table";

const PAGE_SIZE = 25;

function qs(p: ListParams, patch: Partial<ListParams>) {
  const m = { ...p, ...patch };
  const out = new URLSearchParams();
  if (m.view !== "open") out.set("view", m.view);
  if (m.q) out.set("q", m.q);
  if (m.statusId) out.set("status", m.statusId);
  if (m.priorityId) out.set("priority", m.priorityId);
  if (m.groupId) out.set("group", m.groupId);
  if (m.technicianId) out.set("technician", m.technicianId);
  if (m.kind) out.set("kind", m.kind);
  if (m.sort !== "newest") out.set("sort", m.sort);
  if (m.page > 1) out.set("page", String(m.page));
  const s = out.toString();
  return s ? `?${s}` : "";
}

export default async function RequestsPage({ searchParams }: PageProps<"/requests">) {
  const user = await requireUser();
  const p = parseListParams(await searchParams);
  const where = buildListWhere(user, p);
  if (!where) redirect("/forbidden");

  const [settings, options, total, requests] = await Promise.all([
    getSetting("requests"),
    loadRequestOptions(),
    db.request.count({ where }),
    db.request.findMany({
      where,
      include: { ...LIST_INCLUDE, site: { select: { timeZone: true } } },
      orderBy: [SORTS[p.sort].orderBy, { number: "desc" }],
      skip: (p.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  const now = new Date();
  const rows: RequestRow[] = requests.map((r) => ({
    id: r.id,
    number: r.number,
    ref: formatRef(r, settings),
    subject: r.subject,
    requester: r.requester.name,
    technician: r.technician?.name ?? null,
    group: r.group?.name ?? null,
    status: r.status,
    priority: r.priority,
    dueBy: r.resolutionDueAt ? formatDateTime(r.resolutionDueAt, r.site?.timeZone) : null,
    overdue: isOverdueNow(r, now),
    paused: Boolean(r.slaPausedAt) && r.status.statusType !== "COMPLETED",
    created: formatDateTime(r.createdAt, r.site?.timeZone),
  }));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filterSelect = (name: string, value: string, label: string, opts: { value: string; label: string }[], extra?: { value: string; label: string }) => (
    <select name={name} defaultValue={value} aria-label={label} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm">
      <option value="">{label}: any</option>
      {extra ? <option value={extra.value}>{extra.label}</option> : null}
      {opts.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  return (
    <div>
      <PageHeader
        title={VIEWS[p.view]}
        description={`${total} request${total === 1 ? "" : "s"}`}
        actions={
          <>
            <ButtonLink href={`/requests/export${qs(p, { page: 1 })}`} variant="secondary" prefetch={false}>
              Export CSV
            </ButtonLink>
            {can(user, "requests", "create") ? <ButtonLink href="/requests/new">New request</ButtonLink> : null}
          </>
        }
      />
      <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Request views">
        {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => (
          <Link
            key={v}
            href={`/requests${qs(p, { view: v, page: 1 })}`}
            className={`rounded-md px-2.5 py-1 ${v === p.view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {VIEWS[v]}
          </Link>
        ))}
      </nav>
      <form className="mb-4 flex flex-wrap gap-2">
        {p.view !== "open" ? <input type="hidden" name="view" value={p.view} /> : null}
        <input name="q" defaultValue={p.q} placeholder="Search subject, requester or number" aria-label="Search requests" className="w-72 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        {filterSelect("status", p.statusId, "Status", options.status)}
        {filterSelect("priority", p.priorityId, "Priority", options.priority)}
        {filterSelect("group", p.groupId, "Group", options.group, { value: "none", label: "No group" })}
        {filterSelect("technician", p.technicianId, "Technician", options.technician, { value: "none", label: "Unassigned" })}
        {filterSelect("kind", p.kind, "Kind", [
          { value: "INCIDENT", label: "Incidents" },
          { value: "SERVICE_REQUEST", label: "Service requests" },
        ])}
        <select name="sort" defaultValue={p.sort} aria-label="Sort" className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm">
          {(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((s) => (
            <option key={s} value={s}>
              {SORTS[s].label}
            </option>
          ))}
        </select>
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50">Apply</button>
        <Link href={`/requests${p.view !== "open" ? `?view=${p.view}` : ""}`} className="px-2 py-1.5 text-sm text-slate-500 hover:underline">
          Clear
        </Link>
      </form>
      <RequestTable rows={rows} options={{ status: options.status, group: options.group, technician: options.technician }} trash={p.view === "trash"} />
      {pages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {p.page > 1 ? <Link href={`/requests${qs(p, { page: p.page - 1 })}`} className="text-indigo-700">← Previous</Link> : null}
          <span>
            Page {p.page} of {pages}
          </span>
          {p.page < pages ? <Link href={`/requests${qs(p, { page: p.page + 1 })}`} className="text-indigo-700">Next →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
