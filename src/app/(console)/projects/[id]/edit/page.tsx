import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectWhereFor } from "@/lib/projects/service";
import { saveProjectAction } from "../../actions";
import { ProjectForm } from "../../project-form";

export default async function EditProjectPage({ params }: PageProps<"/projects/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const scope = projectWhereFor(user, "edit");
  const p = scope ? await db.project.findFirst({ where: { AND: [scope, { id }] }, include: { requester: { select: { id: true, name: true, email: true } }, owner: { select: { id: true, name: true, email: true } } } }) : null;
  if (!p) notFound();
  const back = `/projects/${id}`;
  return (
    <FormScreen
      title={`Edit ${p.title}`}
      right={
        <ButtonLink href={back} variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <ProjectForm
        lists={{
          priority: (await db.priority.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
          department: (await db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
          site: (await db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((x) => ({ value: x.id, label: x.name })),
        }}
        requester={p.requester}
        types={(await db.projectType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })).map((t) => ({ value: t.id, label: t.name }))}
        action={saveProjectAction.bind(null, id)}
        values={p}
        owner={p.owner}
        submitLabel="Save changes"
        cancelHref={back}
        additional={<RecordFieldInputs defs={await recordFieldDefs("PROJECT")} values={p.customFields} />}
      />
    </FormScreen>
  );
}
