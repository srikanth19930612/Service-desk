import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { choiceLabel } from "@/lib/kept-choices";
import { ORG_LEVEL_LABEL, scopesFor } from "@/lib/org-roles";
import { deleteOrgRole, saveHolders, saveOrgRole } from "../actions";

export default async function OrgRoleEdit({ params }: PageProps<"/admin/org-roles/[id]">) {
  await requireAdmin("admin.organization");
  const { id } = await params;
  const isNew = id === "new";
  const role = isNew ? null : await db.orgRole.findUnique({ where: { id }, include: { holders: true } });
  if (!isNew && !role) notFound();
  const [scopes, people] = role
    ? await Promise.all([
        scopesFor(role.level),
        db.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 2000 }),
      ])
    : [[], []];
  const peopleOptions = people.map((p) => ({ value: p.id, label: `${p.name} (${p.email})` }));
  // Phase 284: each scope's holder is a choice even when switched off or past the first 2000 people,
  // so saving the holders keeps them (marked when switched off).
  const listed = new Set(people.map((p) => p.id));
  const extra = role?.holders.length
    ? await db.user.findMany({ where: { id: { in: role.holders.map((h) => h.userId).filter((x) => !listed.has(x)) } }, select: { id: true, name: true, email: true, isActive: true } })
    : [];
  const optionsFor = (scopeId: string) => {
    const holder = extra.find((p) => p.id === role?.holders.find((h) => h.scopeId === scopeId)?.userId);
    return holder ? [{ value: holder.id, label: choiceLabel(`${holder.name} (${holder.email})`, holder.isActive) }, ...peopleOptions] : peopleOptions;
  };

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/admin/org-roles", label: "Organization roles" }}
        title={isNew ? "New organization role" : role!.name}
        actions={!isNew ? <ConfirmButton action={deleteOrgRole.bind(null, id)} label="Delete" variant="danger" confirm="Delete this role? Templates that name it as an approver will skip it." /> : null}
      />
      <ActionForm action={saveOrgRole.bind(null, isNew ? null : id)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={role?.name} maxLength={80} />
            <FieldError name="name" />
          </Field>
          <Field label="Level" name="level" hint="Changing the level clears the holders.">
            <Select name="level" options={Object.entries(ORG_LEVEL_LABEL).map(([value, label]) => ({ value, label }))} defaultValue={role?.level ?? "DEPARTMENT"} />
            <FieldError name="level" />
          </Field>
        </div>
        <Field label="Description" name="description">
          <Textarea name="description" rows={2} defaultValue={role?.description ?? undefined} maxLength={500} />
        </Field>
        <Checkbox name="isActive" label="Active" defaultChecked={role?.isActive ?? true} />
      </ActionForm>

      {role ? (
        <Card className="p-4">
          <h2 className="mb-1 font-semibold">Who holds it</h2>
          <p className="mb-3 text-sm text-slate-500">One person per {ORG_LEVEL_LABEL[role.level].toLowerCase()}. Leave empty where nobody holds it.</p>
          {scopes.length === 0 ? <p className="text-sm text-slate-500">There is nothing at this level yet.</p> : null}
          <ActionForm action={saveHolders.bind(null, role.id)} submitLabel="Save holders" className="space-y-2">
            {scopes.map((s) => (
              <Field key={s.id} label={s.name} name={`holder_${s.id}`} id={`holder-${s.id}`}>
                <Select
                  id={`holder-${s.id}`}
                  name={`holder_${s.id}`}
                  options={optionsFor(s.id)}
                  placeholder="— Nobody —"
                  defaultValue={role.holders.find((h) => h.scopeId === s.id)?.userId ?? ""}
                />
              </Field>
            ))}
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
