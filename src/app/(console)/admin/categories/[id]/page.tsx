import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { addItem, addSubCategory, deleteCategory, deleteChild, saveCategory, toggleChild } from "../actions";

export default async function CategoryEdit({ params }: PageProps<"/admin/categories/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const [category, groups, technicians] = await Promise.all([
    isNew
      ? null
      : db.category.findUnique({
          where: { id },
          include: { subCategories: { orderBy: { name: "asc" }, include: { items: { orderBy: { name: "asc" } } } } },
        }),
    db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" } }),
  ]);
  if (!isNew && !category) notFound();

  return (
    <div>
      <Link href="/admin/categories" className="text-sm text-indigo-700 hover:underline">
        ← Categories
      </Link>
      <PageHeader
        title={isNew ? "New category" : category!.name}
        actions={
          !isNew ? <ConfirmButton action={deleteCategory.bind(null, id)} label="Delete" variant="danger" confirm="Delete this category and everything under it?" /> : null
        }
      />
      <ActionForm action={saveCategory.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={category?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={category?.description ?? undefined} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Default group" name="defaultGroupId" hint="Used when a new request has no group.">
            <Select name="defaultGroupId" options={groups.map((g) => ({ value: g.id, label: g.name }))} placeholder="— None —" defaultValue={category?.defaultGroupId ?? ""} />
          </Field>
          <Field label="Default technician" name="defaultTechnicianId">
            <Select
              name="defaultTechnicianId"
              options={technicians.map((t) => ({ value: t.id, label: t.name }))}
              placeholder="— None —"
              defaultValue={category?.defaultTechnicianId ?? ""}
            />
          </Field>
        </div>
        <Checkbox name="isActive" label="Active" defaultChecked={category?.isActive ?? true} />
      </ActionForm>

      {category ? (
        <section className="mt-10 max-w-3xl space-y-4">
          <h2 className="text-lg font-semibold">Sub categories and items</h2>
          {category.subCategories.map((s) => (
            <Card key={s.id} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="font-medium">
                  {s.name} {!s.isActive ? <Badge color="#94a3b8">Inactive</Badge> : null}
                </div>
                <div className="flex gap-1">
                  <ConfirmButton action={toggleChild.bind(null, category.id, "sub", s.id)} label={s.isActive ? "Deactivate" : "Activate"} variant="ghost" />
                  <ConfirmButton action={deleteChild.bind(null, category.id, "sub", s.id)} label="Delete" variant="ghost" confirm={`Delete ${s.name} and its items?`} />
                </div>
              </div>
              <ul className="mt-2 space-y-1 pl-4 text-sm">
                {s.items.map((i) => (
                  <li key={i.id} className="flex items-center justify-between">
                    <span>
                      {i.name} {!i.isActive ? <Badge color="#94a3b8">Inactive</Badge> : null}
                    </span>
                    <span className="flex gap-1">
                      <ConfirmButton action={toggleChild.bind(null, category.id, "item", i.id)} label={i.isActive ? "Deactivate" : "Activate"} variant="ghost" />
                      <ConfirmButton action={deleteChild.bind(null, category.id, "item", i.id)} label="Delete" variant="ghost" confirm={`Delete ${i.name}?`} />
                    </span>
                  </li>
                ))}
              </ul>
              <ActionForm action={addItem.bind(null, category.id, s.id)} submitLabel="Add item" className="mt-3 flex flex-wrap items-end gap-2">
                <Field label="New item" name="name">
                  <Input name="name" className="w-56" />
                  <FieldError name="name" />
                </Field>
              </ActionForm>
            </Card>
          ))}
          <ActionForm action={addSubCategory.bind(null, category.id)} submitLabel="Add sub category" className="flex flex-wrap items-end gap-2">
            <Field label="New sub category" name="name">
              <Input name="name" className="w-64" />
              <FieldError name="name" />
            </Field>
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}
