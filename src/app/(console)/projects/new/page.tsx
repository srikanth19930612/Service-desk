import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { Button, ButtonLink, Card, Select } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectTemplateDefaults, templateMilestones, templateTasks } from "@/lib/projects/templates";
import { saveProjectAction } from "../actions";
import { ProjectForm } from "../project-form";

export default async function NewProjectPage({ searchParams }: PageProps<"/projects/new">) {
  const user = await requireUser();
  if (!can(user, "projects", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const templates = await db.projectTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const template = typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;
  const counts = template ? { milestones: templateMilestones(template.milestones).length, tasks: templateTasks(template.tasks).length } : null;
  return (
    <FormScreen
      title="New project"
      subtitle="The project manager is added as a member."
      right={
        <ButtonLink href="/projects" variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      {templates.length ? (
        <Card className="mb-5 max-w-3xl p-4">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-700">Start from a template</span>
              <Select name="template" placeholder="— No template —" defaultValue={template?.id ?? ""} options={templates.map((t) => ({ value: t.id, label: t.name }))} />
            </label>
            <Button type="submit" variant="secondary">
              Use template
            </Button>
          </form>
          {template && counts ? (
            <p className="mt-2 text-sm text-slate-500">
              {template.description ? `${template.description} ` : ""}
              {counts.milestones} milestone(s) and {counts.tasks} task(s) are added, dated from the start date you enter.
            </p>
          ) : null}
        </Card>
      ) : null}
      <ProjectForm
        lists={{
          priority: (await db.priority.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
          department: (await db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
          site: (await db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
        }}
        requester={null}
        types={(await db.projectType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })).map((t) => ({ value: t.id, label: t.name }))}
        key={template?.id ?? "blank"}
        templateId={template?.id}
        action={saveProjectAction.bind(null, null)}
        values={template ? projectTemplateDefaults(template.defaults) : {}}
        owner={{ id: user.id, name: user.name, email: user.email }}
        submitLabel="Create project"
        cancelHref="/projects"
        additional={<RecordFieldInputs defs={await recordFieldDefs("PROJECT")} values={{}} />}
      />
    </FormScreen>
  );
}
