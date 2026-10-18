import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ListScreen, ViewSelector } from "@/components/screens";
import { Badge, ButtonLink, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PROJECT_STATUS_LABEL, projectProgress, projectWhereFor } from "@/lib/projects/service";
import { getSetting } from "@/lib/settings";

const VIEWS = { open: "Open", mine: "My projects", closed: "Closed", all: "All" } as const;
type View = keyof typeof VIEWS;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");

export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const user = await requireUser();
  const scope = projectWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const byView: Record<View, Prisma.ProjectWhereInput> = {
    open: { status: { in: ["PLANNED", "ACTIVE", "ON_HOLD"] } },
    mine: { OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }] },
    closed: { status: { in: ["COMPLETED", "CANCELLED"] } },
    all: {},
  };
  const [rows, settings] = await Promise.all([
    db.project.findMany({
      where: { AND: [scope, byView[view]] },
      orderBy: [{ endDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      include: {
        owner: { select: { name: true } },
        tasks: { select: { percent: true, estimatedHours: true, status: true } },
        milestones: { select: { done: true } },
        _count: { select: { members: true } },
      },
      take: 500,
    }),
    getSetting("operations"),
  ]);
  const now = new Date();
  return (
    <ListScreen
      selector={<ViewSelector title={VIEWS[view]} count={`${rows.length} project${rows.length === 1 ? "" : "s"}`} label="Project views" current={view} views={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: `/projects?view=${v}` }))} />}
      right={
        <>
          <ButtonLink href="/projects/resources" variant="secondary">
            Resources
          </ButtonLink>
          {can(user, "projects", "create") ? <ButtonLink href="/projects/new">New project</ButtonLink> : null}
        </>
      }
    >
      <Table flush head={["Number", "Title", "Status", "Progress", "Milestones", "Tasks", "Manager", "Ends"]} empty="No projects here.">
        {rows.map((p) => (
          <tr key={p.id}>
            <Td className="whitespace-nowrap text-slate-500">
              {settings.projectPrefix}
              {p.number}
            </Td>
            <Td>
              <Link href={`/projects/${p.id}`} className="font-medium text-indigo-700 hover:underline">
                {p.title}
              </Link>
            </Td>
            <Td>
              <Badge color={PROJECT_STATUS_LABEL[p.status].color}>{PROJECT_STATUS_LABEL[p.status].label}</Badge>
            </Td>
            <Td className="tabular-nums">{projectProgress(p.tasks)}%</Td>
            <Td className="tabular-nums">{p.milestones.length ? `${p.milestones.filter((m) => m.done).length}/${p.milestones.length}` : "—"}</Td>
            <Td className="tabular-nums">{p.tasks.length ? `${p.tasks.filter((t) => t.status === "COMPLETED").length}/${p.tasks.length}` : "—"}</Td>
            <Td>{p.owner?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">
              {day(p.endDate)}
              {p.endDate && p.endDate < now && p.status !== "COMPLETED" && p.status !== "CANCELLED" ? (
                <span className="ml-1 text-xs text-red-700">({Math.ceil((now.getTime() - p.endDate.getTime()) / 86_400_000)} days late)</span>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
