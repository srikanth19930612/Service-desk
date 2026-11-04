import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ListScreen, listToolButton, NewSplitButton, Paging, rowTitleLink, TaskRing, ViewSelector } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectProgress, projectWhereFor } from "@/lib/projects/service";
import { getSetting } from "@/lib/settings";
import { pageNumber } from "@/lib/record-number";

const VIEWS = { open: "Open", mine: "My projects", closed: "Closed", all: "All" } as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");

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
    canCreate ? db.projectTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  const now = new Date();
  return (
    <ListScreen
      selector={<ViewSelector title={VIEWS[view]} label="Project views" current={view} views={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: `/projects?view=${v}` }))} />}
      right={
        <>
          <Link href="/projects/gantt" className={listToolButton}>
            Gantt view
          </Link>
          <Link href="/projects/resources" className={listToolButton}>
            Resources
          </Link>
        </>
      }
      toolbar={canCreate ? <NewSplitButton href="/projects/new" label="New project" templates={templates} templateHref={(id) => `/projects/new?template=${encodeURIComponent(id)}`} /> : null}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/projects?view=${view}&page=${n}`} />}
    >
      <Table flush head={["Number", "Title", "Status", "Milestones", "Tasks", "Manager", "Ends"]} empty="No projects here.">
        {rows.map((p) => (
          <tr key={p.id}>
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
  );
}
