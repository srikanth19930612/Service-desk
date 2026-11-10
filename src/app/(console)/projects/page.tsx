import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { X } from "lucide-react";
import { ListScreen, listToolButton, NewSplitButton, Paging, rowTitleLink, TaskRing, ViewSelector } from "@/components/screens";
import { BulkForm } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Badge, Input, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectFeeds } from "@/lib/projects/feeds";
import { projectProgress, projectWhereFor } from "@/lib/projects/service";
import { formatDateTime } from "@/lib/time";
import { bulkDeleteProjectsAction } from "./actions";
import { getSetting } from "@/lib/settings";
import { pageNumber } from "@/lib/record-number";

const VIEWS = { open: "Open", mine: "My projects", closed: "Closed", all: "All" } as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
const FORM = "project-bulk";

export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const user = await requireUser();
  const scope = projectWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const page = pageNumber(sp.page);
  const byView: Record<View, Prisma.ProjectWhereInput> = {
    open: { status: { statusType: "PENDING" } },
    mine: { OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }] },
    closed: { status: { statusType: "COMPLETED" } },
    all: {},
  };
  const where: Prisma.ProjectWhereInput = { AND: [scope, byView[view]] };
  const canCreate = can(user, "projects", "create");
  // Phase 146: Delete on the selected projects (each checked again), Import Project(s) and Project Feeds.
  const canDelete = can(user, "projects", "delete");
  const canImport = can(user, "admin.data", "manage");
  const feedsOpen = sp.feeds === "1";
  const feedQ = typeof sp.feedq === "string" ? sp.feedq.slice(0, 100) : "";
  const here = (extra: Record<string, string>) => `/projects?${new URLSearchParams({ view, ...(page > 1 ? { page: String(page) } : {}), ...extra })}`;
  const [rows, total, settings, templates] = await Promise.all([
    db.project.findMany({
      where,
      orderBy: [{ endDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }],
      include: {
        owner: { select: { name: true } },
        status: { select: { name: true, color: true, statusType: true } },
        tasks: { select: { percent: true, estimatedHours: true, status: true } },
        milestones: { select: { done: true } },
        _count: { select: { members: true } },
      },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
    }),
    db.project.count({ where }),
    getSetting("operations"),
    canCreate
      ? db.projectTemplate.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true },
        })
      : [],
  ]);
  const feeds = feedsOpen ? await projectFeeds(user, { q: feedQ }) : [];
  const now = new Date();
  return (
    <>
      <ListScreen
        selector={
          <ViewSelector
            title={VIEWS[view]}
            label="Project views"
            current={view}
            views={(Object.keys(VIEWS) as View[]).map((v) => ({
              key: v,
              label: VIEWS[v],
              href: `/projects?view=${v}`,
            }))}
          />
        }
        right={
          <>
            <Link href="/projects/gantt" className={listToolButton}>
              Gantt view
            </Link>
            <Link href="/projects/resources" className={listToolButton}>
              Resources
            </Link>
            <Link href={here(feedsOpen ? {} : { feeds: "1" })} className={listToolButton} aria-expanded={feedsOpen}>
              Project feeds
            </Link>
          </>
        }
        toolbar={
          <>
            {canCreate ? <NewSplitButton href="/projects/new" label="New project" templates={templates} templateHref={(id) => `/projects/new?template=${encodeURIComponent(id)}`} /> : null}
            {canDelete ? (
              <button type="submit" form={FORM} name="op" value="trash" className={listToolButton}>
                Delete
              </button>
            ) : null}
            {canImport ? (
              <Link href="/admin/import?module=projects" className={listToolButton}>
                Import projects
              </Link>
            ) : null}
          </>
        }
        paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/projects?view=${view}&page=${n}`} />}
      >
        {canDelete ? <BulkForm id={FORM} action={bulkDeleteProjectsAction} confirm={{ trash: "Delete the selected projects?" }} /> : null}
        <Table
          flush
          head={[...(canDelete ? [<SelectAll key="all" name="ids" form={FORM} label="Select all projects" />] : []), "Number", "Title", "Status", "Milestones", "Tasks", "Manager", "Ends"]}
          empty="No projects here."
        >
          {rows.map((p) => (
            <tr key={p.id}>
              {canDelete ? (
                <td className="w-[1%] py-3 pl-4 md:pl-6">
                  <input type="checkbox" form={FORM} name="ids" value={p.id} aria-label={`Select ${settings.projectPrefix}${p.number}`} className="h-4 w-4 accent-indigo-600" />
                </td>
              ) : null}
              <Td className="whitespace-nowrap text-sd-label">
                {settings.projectPrefix}
                {p.number}
              </Td>
              <Td>
                <Link href={`/projects/${p.id}`} className={rowTitleLink}>
                  {p.title}
                </Link>
              </Td>
              <Td>
                <Badge color={p.status.color ?? "#64748b"}>{p.status.name}</Badge>
              </Td>
              <Td className="tabular-nums">{p.milestones.length ? `${p.milestones.filter((m) => m.done).length}/${p.milestones.length}` : "—"}</Td>
              <Td>
                <TaskRing percent={projectProgress(p.tasks)} done={p.tasks.filter((t) => t.status === "COMPLETED").length} total={p.tasks.length} />
              </Td>
              <Td>{p.owner?.name ?? "—"}</Td>
              <Td className="whitespace-nowrap">
                {day(p.endDate)}
                {p.endDate && p.endDate < now && p.status.statusType !== "COMPLETED" ? (
                  <span className="ml-1 text-xs text-red-700">({Math.ceil((now.getTime() - p.endDate.getTime()) / 86_400_000)} days late)</span>
                ) : null}
              </Td>
            </tr>
          ))}
        </Table>
      </ListScreen>
      {feedsOpen ? (
        <aside aria-label="Project feeds" className="fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-sd-border bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-sd-border px-4 py-3">
            <h2 className="text-[0.9333rem] font-semibold text-sd-title">Project feeds</h2>
            <Link href={here({})} title="Close" className="inline-flex h-[2rem] w-[2rem] items-center justify-center rounded text-sd-muted hover:bg-slate-100">
              <X className="h-4 w-4" aria-hidden />
              <span className="sr-only">Close project feeds</span>
            </Link>
          </div>
          <form action="/projects" role="search" className="border-b border-sd-border px-4 py-2">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="feeds" value="1" />
            <Input name="feedq" defaultValue={feedQ} placeholder="Search by project" aria-label="Search project feeds" />
          </form>
          <ol className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {feeds.length ? null : <li className="px-4 py-6 text-center text-[0.8667rem] text-sd-muted">Nothing has happened in these projects yet.</li>}
            {feeds.map((f) => (
              <li key={f.id} className="flex gap-3 px-4 py-3 text-[0.8667rem]">
                <span
                  className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold ${f.deleted ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700"}`}
                  aria-hidden
                >
                  {f.deleted ? "−" : "+"}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-sd-title">{f.title}</p>
                  {f.detail ? <p className="text-sd-text">{f.detail}</p> : null}
                  <p className="text-sd-text">
                    {f.milestone ? <>In milestone {f.milestone.title} of project </> : <>In project </>}
                    <Link href={f.milestone ? `/projects/${f.project.id}/milestones/${f.milestone.id}` : `/projects/${f.project.id}`} className="text-indigo-700 hover:underline">
                      {f.project.title}
                    </Link>
                  </p>
                  <p className="text-xs text-sd-muted">
                    by {f.by} on {formatDateTime(f.at)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      ) : null}
    </>
  );
}
