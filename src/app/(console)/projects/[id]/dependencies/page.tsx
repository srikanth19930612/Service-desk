// Phase 177: a project's task dependency diagram, the reference's Task Dependency view: the
// project, its milestones and their tasks, with an arrow for each task that waits on another;
// across the page or down it, and printable (Save as PDF).
import Link from "next/link";
import { notFound } from "next/navigation";
import { X } from "lucide-react";
import { DependencyDiagram, DependencyList } from "@/components/dependency-diagram";
import { Card, cx, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { projectDependencies } from "@/lib/projects/dependency-data";
import type { GraphNode } from "@/lib/projects/dependency-graph";

const toggle = (on: boolean) => cx("px-3 py-1 text-[0.8125rem]", on ? "bg-indigo-50 font-medium text-indigo-700" : "text-sd-text hover:bg-slate-50");
const tool = "inline-flex h-[2rem] items-center rounded border border-sd-input bg-white px-2.5 text-[0.8667rem] text-sd-text hover:bg-slate-50";

export default async function ProjectDependenciesPage({ params, searchParams }: PageProps<"/projects/[id]/dependencies">) {
  const user = await requireUser();
  const { id } = await params;
  const vertical = (await searchParams).dir === "vertical";
  const data = await projectDependencies(user, id);
  if (!data) notFound();
  const hrefOf = (n: GraphNode) => (n.kind === "project" ? `/projects/${id}` : n.kind === "milestone" ? `/projects/${id}/milestones/${n.id}` : `/tasks/project/${n.id}`);
  return (
    <div className="space-y-3">
      <PageHeader
        back={{ href: `/projects/${id}`, label: data.ref }}
        title="Task dependency"
        description={`${data.ref} ${data.title}: its milestones and tasks, and which task waits on which.`}
        actions={
          <Link href={`/projects/${id}`} title="Close" className="inline-flex h-[2rem] w-[2rem] items-center justify-center rounded text-sd-muted hover:bg-slate-100">
            <X className="h-4 w-4" aria-hidden />
            <span className="sr-only">Close the task dependency view</span>
          </Link>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Direction" className="inline-flex divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={`/projects/${id}/dependencies`} aria-current={!vertical ? "page" : undefined} className={toggle(!vertical)}>
            Horizontal view
          </Link>
          <Link href={`/projects/${id}/dependencies?dir=vertical`} aria-current={vertical ? "page" : undefined} className={toggle(vertical)}>
            Vertical view
          </Link>
        </nav>
        <Link href={`/print/projects/${id}/dependencies${vertical ? "?dir=vertical" : ""}`} target="_blank" rel="noopener" className={tool}>
          Save as PDF
        </Link>
        <p className="text-[0.8125rem] text-sd-muted">Dashed lines: milestones and their tasks. Arrows: a task waits on the one the arrow comes from.</p>
      </div>
      <Card className="overflow-auto p-2">
        <DependencyDiagram graph={data.graph} vertical={vertical} hrefOf={hrefOf} label={`Task dependency diagram of ${data.title}`} />
      </Card>
      <section aria-labelledby="dep-list" className="space-y-1">
        <h2 id="dep-list" className="text-[0.9333rem] font-semibold text-sd-title">
          Which task waits on which
        </h2>
        <DependencyList graph={data.graph} />
      </section>
    </div>
  );
}
