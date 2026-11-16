// Phase 178: a project's "Add task from template", as in the reference: the task templates offered
// for projects, ticked one or more at a time, and the milestone the tasks go under.
import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { FormScreen } from "@/components/screens";
import { Card, Field, Select, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "@/lib/projects/trash";
import { projectAccess, seesMilestone } from "@/lib/projects/service";
import { projectTaskTemplates } from "@/lib/projects/task-templates";
import { addTasksFromTemplatesAction } from "../../../actions";

export default async function AddTasksFromTemplatesPage({ params, searchParams }: PageProps<"/projects/[id]/tasks/from-template">) {
  const user = await requireUser();
  const { id } = await params;
  // Phase 184: from a milestone's page, that milestone is chosen already.
  const preset = (await searchParams).milestone;
  const access = await projectAccess(user, id);
  if (!access?.tasks.add) notFound();
  const [p, templates] = await Promise.all([
    db.project.findUnique({ where: { id }, select: { title: true, milestones: { where: LIVE_MILESTONE, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, title: true, ownerId: true } } } }),
    projectTaskTemplates(),
  ]);
  if (!p) notFound();
  const milestones = p.milestones.filter((m) => seesMilestone(access, user.id, m));
  return (
    <FormScreen title="Add task from template" back={`/projects/${id}?tab=tasks`}>
      <Card className="max-w-4xl p-5">
        <p className="mb-4 text-sm text-slate-500">
          Each ticked template becomes a task of {p.title}, with the template&apos;s title, description, type, group, priority, estimate and cost; its due day counts from today.
        </p>
        {templates.length ? (
          <ActionForm action={addTasksFromTemplatesAction.bind(null, id)} submitLabel="Add task(s)" className="space-y-4">
            <Table head={["", "Template", "Task title", "Description"]}>
              {templates.map((t) => (
                <tr key={t.id}>
                  <Td className="w-[1%]">
                    <input type="checkbox" name="templateIds" value={t.id} aria-label={`Use ${t.name}`} className="h-4 w-4 accent-indigo-600" />
                  </Td>
                  <Td className="font-medium text-slate-900">{t.name}</Td>
                  <Td>{t.title}</Td>
                  <Td className="text-slate-500">{t.description ? (t.description.length > 120 ? `${t.description.slice(0, 119)}…` : t.description) : "—"}</Td>
                </tr>
              ))}
            </Table>
            {milestones.length ? (
              <Field label="Milestone" name="milestoneId" id="tpl-milestone" hint="Leave empty for tasks of the project itself.">
                <Select
                  name="milestoneId"
                  id="tpl-milestone"
                  options={milestones.map((m) => ({ value: m.id, label: m.title }))}
                  placeholder="— No milestone —"
                  defaultValue={typeof preset === "string" && milestones.some((m) => m.id === preset) ? preset : ""}
                />
                <FieldError name="milestoneId" />
              </Field>
            ) : null}
          </ActionForm>
        ) : (
          <p className="text-sm text-slate-500">No task templates are offered for projects. Add them in Setup &gt; Templates &amp; Forms &gt; Task templates.</p>
        )}
      </Card>
    </FormScreen>
  );
}
