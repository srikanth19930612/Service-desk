import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { readRules } from "@/lib/projects/rules";
import { projectAccess, projectStatusOptions } from "@/lib/projects/service";
import { recordAttachments } from "@/lib/record-attachments";
import { saveProjectAction } from "../../actions";
import { ProjectForm } from "../../project-form";
import { OverwriteBox } from "@/components/action-form";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";

export default async function EditProjectPage({ params }: PageProps<"/projects/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const access = await projectAccess(user, id);
  // Phase 275: what this page has seen, taken before the project is read (a change in between only asks).
  const seen = await seenMark("Project", id);
  const p = access?.projects.edit
    ? await db.project.findUnique({ where: { id }, include: { requester: { select: { id: true, name: true, email: true } }, owner: { select: { id: true, name: true, email: true } } } })
    : null;
  if (!p) notFound();
  const back = `/projects/${id}`;
  return (
    <FormScreen
      title={`Edit ${p.title}`}
      back={back}
    >
      <ProjectForm
        lists={{
          priority: (await db.priority.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
          department: (await db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
          site: (await db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
        }}
        requester={p.requester}
        types={(await db.projectType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })).map((t) => ({ value: t.id, label: t.name }))}
        statuses={await projectStatusOptions(p.statusId)}
        action={saveProjectAction.bind(null, id)}
        values={p}
        owner={p.owner}
        effortFromTasks={readRules(p.settings).aggregateEffort}
        files={await recordAttachments("project", id)}
        submitLabel="Save changes"
        cancelHref={back}
        additional={
          <>
            <RecordFieldInputs defs={await recordFieldDefs("PROJECT")} values={p.customFields} />
            <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
            <OverwriteBox href={back} />
          </>
        }
      />
    </FormScreen>
  );
}
