import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { normalizePermissions, PROJECT_AREAS, PROJECT_OPS, PROJECT_VISIBILITY } from "@/lib/projects/permissions";
import { deleteProjectRole, saveProjectRole } from "../actions";

export default async function ProjectRolePage({ params }: PageProps<"/admin/project-roles/[id]">) {
  await requireAdmin("admin.assets");
  const { id } = await params;
  const isNew = id === "new";
  const role = isNew ? null : await db.projectRole.findUnique({ where: { id }, include: { _count: { select: { members: true, templateMembers: true } } } });
  if (!isNew && !role) notFound();
  // A new role starts like the reference's: viewing tasks only.
  const perms = normalizePermissions(role?.permissions ?? { tasks: { view: true } });
  const visibility = role?.visibility ?? "TASKS";

  return (
    <div>
      <PageHeader
        back={{ href: "/admin/project-roles", label: "Project roles" }}
        title={isNew ? "New project role" : role!.name}
        description={role?.systemKey ? "Built-in role: it can be renamed, changed or switched off, but not deleted." : undefined}
        actions={
          role && !role.systemKey ? (
            <ConfirmButton
              action={deleteProjectRole.bind(null, role.id)}
              label="Delete"
              variant="danger"
              confirm={role._count.members || role._count.templateMembers ? "This role is in use (by project members or project template members); it cannot be deleted until no one holds it." : "Delete this role?"}
            />
          ) : null
        }
      />
      <ActionForm action={saveProjectRole.bind(null, role?.id ?? null)} submitLabel={isNew ? "Add role" : "Save role"} className="max-w-4xl space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={role?.name} required maxLength={200} />
            <FieldError name="name" />
          </Field>
          <Field label="Description" name="description">
            <Textarea name="description" rows={2} defaultValue={role?.description ?? ""} />
          </Field>
        </div>

        <fieldset className="min-w-0 space-y-2">
          <legend className="text-sm font-semibold text-sd-title">Access permissions</legend>
          <p className="text-xs text-sd-muted">Full control includes every other column. Any permission includes View. A person&apos;s Setup role still has to allow editing or deleting projects.</p>
          <div className="overflow-x-auto rounded-lg border border-sd-border bg-white">
            <table className="min-w-full text-sm">
              <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
                <tr>
                  <th className="px-3 py-2">Access levels</th>
                  {PROJECT_OPS.map((o) => (
                    <th key={o.key} className="px-3 py-2 text-center font-medium">
                      {o.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PROJECT_AREAS.map((a) => (
                  <tr key={a.key}>
                    <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap">
                      {a.label}
                    </th>
                    {PROJECT_OPS.map((o) => (
                      <td key={o.key} className="px-3 py-2 text-center">
                        <input type="checkbox" name={`${a.key}.${o.key}`} defaultChecked={perms[a.key][o.key]} aria-label={`${a.label}: ${o.label}`} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <FieldError name="permissions" />
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-sd-title">Project members with this role see</legend>
          {PROJECT_VISIBILITY.map((v) => (
            <label key={v.value} className="flex items-start gap-2 text-sm">
              <input type="radio" name="visibility" value={v.value} defaultChecked={visibility === v.value} className="mt-1" />
              <span>
                {v.label}
                <span className="block text-xs text-sd-muted">{v.hint}</span>
              </span>
            </label>
          ))}
          <FieldError name="visibility" />
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Sort order" name="sortOrder" hint="Roles are listed in this order on the Members tab.">
            <Input name="sortOrder" type="number" min={0} defaultValue={role?.sortOrder ?? 0} />
            <FieldError name="sortOrder" />
          </Field>
          <label className="flex items-center gap-2 self-end text-sm">
            <input type="checkbox" name="isActive" defaultChecked={role?.isActive ?? true} />
            Active (inactive roles stay with the members who hold them but cannot be given)
          </label>
        </div>
      </ActionForm>
    </div>
  );
}
