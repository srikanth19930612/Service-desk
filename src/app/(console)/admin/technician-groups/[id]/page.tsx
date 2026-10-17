import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteTechnicianGroup, saveTechnicianGroup } from "../actions";

export default async function TechnicianGroupEdit({ params }: PageProps<"/admin/technician-groups/[id]">) {
  await requireAdmin("admin.users");
  const { id } = await params;
  const isNew = id === "new";
  const [group, sites, technicians] = await Promise.all([
    isNew ? null : db.technicianGroup.findUnique({ where: { id }, include: { members: true } }),
    db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" } }),
  ]);
  if (!isNew && !group) notFound();
  const members = new Set(group?.members.map((m) => m.userId));

  return (
    <div>
      <Link href="/admin/technician-groups" className="text-sm text-indigo-700 hover:underline">
        ← Technician groups
      </Link>
      <PageHeader
        title={isNew ? "New technician group" : group!.name}
        actions={
          !isNew ? (
            <ConfirmButton action={deleteTechnicianGroup.bind(null, id)} label="Delete" variant="danger" confirm="Delete this group?" />
          ) : null
        }
      />
      <ActionForm action={saveTechnicianGroup.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={group?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={group?.description ?? undefined} />
        </Field>
        <Field label="Group email" name="email" hint="Optional: notifications for unassigned requests go here.">
          <Input name="email" type="email" defaultValue={group?.email ?? undefined} />
          <FieldError name="email" />
        </Field>
        <Field label="Site" name="siteId">
          <Select name="siteId" options={sites.map((s) => ({ value: s.id, label: s.name }))} placeholder="— All sites —" defaultValue={group?.siteId ?? ""} />
        </Field>
        <fieldset className="rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium">Members</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {technicians.map((t) => (
              <Checkbox key={t.id} name="memberIds" value={t.id} label={t.name} defaultChecked={members.has(t.id)} />
            ))}
            {technicians.length === 0 ? <p className="text-sm text-slate-500">No technicians yet.</p> : null}
          </div>
        </fieldset>
        <Checkbox name="isActive" label="Active" defaultChecked={group?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
