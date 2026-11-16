// Phase 186: a project template's Task Dependency view, as the reference has it on the template
// editor: the template, its milestones and their tasks, with an arrow for each task that waits on
// another; across the page or down it. The same drawing as a project's (Phase 177).
import Link from "next/link";
import { notFound } from "next/navigation";
import { DependencyDiagram, DependencyList } from "@/components/dependency-diagram";
import { Card, cx, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dependencyGraph } from "@/lib/projects/dependency-graph";
import { templateGraphInput, templateMilestones, templateTasks } from "@/lib/projects/templates";

const toggle = (on: boolean) => cx("px-3 py-1 text-[0.8125rem]", on ? "bg-indigo-50 font-medium text-indigo-700" : "text-sd-text hover:bg-slate-50");

export default async function ProjectTemplateDependenciesPage({ params, searchParams }: PageProps<"/admin/operations-templates/[id]/dependencies">) {
  await requireAdmin("admin.assets");
  const m = /^project-(.+)$/.exec((await params).id);
  if (!m) notFound();
  const row = await db.projectTemplate.findUnique({ where: { id: m[1] }, select: { id: true, name: true, milestones: true, tasks: true } });
  if (!row) notFound();
  const vertical = (await searchParams).dir === "vertical";
  const input = templateGraphInput(templateMilestones(row.milestones), templateTasks(row.tasks));
  const graph = dependencyGraph({ title: row.name, done: false }, input.milestones, input.tasks, input.links);
  const edit = `/admin/operations-templates/project-${row.id}`;
  const base = `${edit}/dependencies`;
  return (
    <div className="space-y-3">
      <PageHeader back={{ href: edit, label: row.name }} title="Task dependency" description={`The template "${row.name}": its milestones and tasks, and which task waits on which. Edit the waits in the template's Task dependencies box.`} />
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Direction" className="inline-flex divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={base} aria-current={!vertical ? "page" : undefined} className={toggle(!vertical)}>
            Horizontal view
          </Link>
          <Link href={`${base}?dir=vertical`} aria-current={vertical ? "page" : undefined} className={toggle(vertical)}>
            Vertical view
          </Link>
        </nav>
        <p className="text-[0.8125rem] text-sd-muted">Dashed lines: milestones and their tasks. Arrows: a task waits on the one the arrow comes from.</p>
      </div>
      <Card className="overflow-auto p-2">
        <DependencyDiagram graph={graph} vertical={vertical} hrefOf={() => edit} label={`Task dependency diagram of the template ${row.name}`} />
      </Card>
      <section aria-labelledby="dep-list" className="space-y-1">
        <h2 id="dep-list" className="text-[0.9333rem] font-semibold text-sd-title">
          Which task waits on which
        </h2>
        <DependencyList graph={graph} empty="No task waits on another yet. Add the waits in the template's Task dependencies box." />
      </section>
    </div>
  );
}
