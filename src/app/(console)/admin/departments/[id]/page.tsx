import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteDepartment, saveDepartment } from "../actions";

export default async function DepartmentEdit({ params }: PageProps<"/admin/departments/[id]">) {
  await requireAdmin("admin.organization");
  const { id } = await params;
  const isNew = id === "new";
  const [dept, sites, users] = await Promise.all([
    isNew ? null : db.department.findUnique({ where: { id } }),
    db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
  ]);
  if (!isNew && !dept) notFound();

  return (
    <div>
      <Link href="/admin/departments" className="text-sm text-indigo-700 hover:underline">
        ← Departments
      </Link>
      <PageHeader
        title={isNew ? "New department" : dept!.name}
        actions={
          !isNew ? (
            <ConfirmButton action={deleteDepartment.bind(null, id)} label="Delete" variant="danger" confirm="Delete this department?" />
          ) : null
        }
      />
      <ActionForm action={saveDepartment.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={dept?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Site" name="siteId">
          <Select
            name="siteId"
            options={sites.map((s) => ({ value: s.id, label: s.name }))}
            placeholder="— All sites —"
            defaultValue={dept?.siteId ?? ""}
          />
        </Field>
        <Field label="Department head" name="headId" hint="Can be used as an approver.">
          <Select
            name="headId"
            options={users.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
            placeholder="— None —"
            defaultValue={dept?.headId ?? ""}
          />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={dept?.description ?? undefined} />
        </Field>
      </ActionForm>
    </div>
  );
}
