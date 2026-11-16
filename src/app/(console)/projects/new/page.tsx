import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { defaultProjectStatusId, projectStatusOptions } from "@/lib/projects/service";
import { projectTemplateDefaults, templateMilestones, templateTasks } from "@/lib/projects/templates";
import { saveProjectAction } from "../actions";
import { ProjectForm } from "../project-form";

export default async function NewProjectPage({ searchParams }: PageProps<"/projects/new">) {
  const user = await requireUser();
  if (!can(user, "projects", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const templates = await db.projectTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const template = typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;
  const counts = template
    ? {
        milestones: templateMilestones(template.milestones).length,
        tasks: templateTasks(template.tasks).length,
        // Phase 186: people whose accounts are switched off are left out.
        members: await db.projectTemplateMember.count({ where: { templateId: template.id, user: { isActive: true } } }),
      }
    : null;
  return (
    <FormScreen
      title="New project"
      subtitle="The project manager is added as a member."
      back="/projects"
      template={{
        options: templates.map((t) => ({ id: t.id, name: t.name })),
        current: template?.id,
        noneLabel: "— No template —",
        hint:
          template && counts
            ? `${template.description ? `${template.description} ` : ""}${counts.milestones} milestone(s) and ${counts.tasks} task(s) are added, dated from the start date you enter.${counts.members ? ` ${counts.members} member(s) join the project in their roles, and the template's settings apply.` : " The template's settings apply."}`
            : undefined,
      }}
    >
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
        statuses={await projectStatusOptions()}
        values={{ statusId: await defaultProjectStatusId().catch(() => undefined), ...(template ? projectTemplateDefaults(template.defaults) : {}) }}
        owner={{ id: user.id, name: user.name, email: user.email }}
        submitLabel="Create project"
        cancelHref="/projects"
        additional={<RecordFieldInputs defs={await recordFieldDefs("PROJECT")} values={{}} />}
      />
    </FormScreen>
  );
}
