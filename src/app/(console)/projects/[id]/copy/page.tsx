import { notFound, redirect } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { FormScreen } from "@/components/screens";
import { ButtonLink, Card, Field, Input } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectWhereFor } from "@/lib/projects/service";
import { copyProjectAction, saveProjectAsTemplateAction } from "../../actions";

export default async function CopyProjectPage({ params }: PageProps<"/projects/[id]/copy">) {
  const user = await requireUser();
  if (!can(user, "projects", "create")) redirect("/forbidden");
  const { id } = await params;
  const scope = projectWhereFor(user, "view");
  const p = scope ? await db.project.findFirst({ where: { AND: [scope, { id, isDeleted: false }] }, select: { id: true, title: true } }) : null;
  if (!p) notFound();
  return (
    <FormScreen
      title={`Copy ${p.title}`}
      right={
        <ButtonLink href={`/projects/${id}`} variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <div className="grid max-w-4xl gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-1 font-semibold">Copy project</h2>
          <p className="mb-4 text-sm text-slate-500">A new planned project with the same details.</p>
          <ActionForm action={copyProjectAction.bind(null, id)} submitLabel="Copy project">
            <Field label="Title" name="title">
              <Input name="title" defaultValue={`Copy of ${p.title}`} />
              <FieldError name="title" />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="withPlan" defaultChecked /> Copy the milestones and tasks too
            </label>
          </ActionForm>
        </Card>
        {can(user, "admin.assets", "manage") ? (
          <Card className="p-5">
            <h2 className="mb-1 font-semibold">Save as template</h2>
            <p className="mb-4 text-sm text-slate-500">Saves the milestones and tasks as a project template; dates become days after the start.</p>
            <ActionForm action={saveProjectAsTemplateAction.bind(null, id)} submitLabel="Save as template">
              <Field label="Template name" name="name">
                <Input name="name" defaultValue={p.title} />
                <FieldError name="name" />
              </Field>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </FormScreen>
  );
}
