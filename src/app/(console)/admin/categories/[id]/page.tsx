import Link from "next/link";
import { notFound } from "next/navigation";
import type { ComponentProps } from "react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { SortableTable } from "@/components/sortable-table";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { followingFields } from "@/lib/requests/category-admin";
import { addItem, addSubCategory, deleteCategory, deleteChild, saveCategory, saveFieldChoices, saveList, toggleChild } from "../actions";

const inOrder = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };
const KIND_LABEL = { INCIDENT: "Incidents", SERVICE_REQUEST: "Service requests" } as const;
const KIND_OPTIONS = [{ value: "", label: "Both" }, ...Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))];
const cell = "h-8 rounded border border-sd-input bg-white px-2 text-sm";

/** Phase 490: one parent's rows in a form: put in order, renamed, switched off, and (items) what they are offered on. */
function RowsForm({ action, level, rows }: { action: ComponentProps<typeof ActionForm>["action"]; level: "sub" | "item"; rows: { id: string; name: string; isActive: boolean; kind?: keyof typeof KIND_LABEL | null }[] }) {
  if (!rows.length) return null;
  const item = level === "item";
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-sm font-medium text-indigo-700">{item ? "Edit these items" : "Edit names and order"}</summary>
      <ActionForm action={action} submitLabel={item ? "Save items" : "Save sub categories"} className="mt-3 space-y-3">
        <SortableTable
          head={["Name", ...(item ? ["Offered on"] : []), "Order", "Active"]}
          rows={rows.map((r, i) => ({
            key: r.id,
            label: r.name,
            cells: [
              <div key="name">
                <input type="hidden" name="row" value={r.id} />
                <input name={`name_${r.id}`} aria-label={`Name of ${r.name}`} defaultValue={r.name} maxLength={200} className={`${cell} w-52 max-w-full`} />
                <FieldError name={`name_${r.id}`} />
              </div>,
              ...(item
                ? [
                    <select key="kind" name={`kind_${r.id}`} aria-label={`${r.name} is offered on`} defaultValue={r.kind ?? ""} className={cell}>
                      {KIND_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>,
                  ]
                : []),
              <input key="order" type="number" min={0} max={9999} name={`order_${r.id}`} aria-label={`Order of ${r.name}`} defaultValue={i + 1} data-order className={`${cell} w-16`} />,
              <input key="active" type="checkbox" name={`active_${r.id}`} aria-label={`${r.name} is active`} defaultChecked={r.isActive} />,
            ],
          }))}
        />
      </ActionForm>
    </details>
  );
}

export default async function CategoryEdit({ params }: PageProps<"/admin/categories/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const [category, groups, technicians] = await Promise.all([
    isNew
      ? null
      : db.category.findUnique({
          where: { id },
          include: { subCategories: { ...inOrder, include: { items: inOrder } } },
        }),
    db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" } }),
  ]);
  if (!isNew && !category) notFound();
  // Phase 490: the additional fields (a make) whose choices follow the category.
  const fields = category ? await followingFields(category.id) : [];

  return (
    <div>
      <PageHeader back={{ href: "/admin/categories", label: "Categories" }}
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
        <Field label="Order" name="sortOrder" hint="Lower numbers come first; equal ones go by name.">
          <Input name="sortOrder" type="number" min={0} max={9999} defaultValue={category?.sortOrder ?? 0} className="w-28" />
          <FieldError name="sortOrder" />
        </Field>
        <Checkbox name="isActive" label="Active" defaultChecked={category?.isActive ?? true} />
      </ActionForm>

      {category ? (
        <section className="mt-10 max-w-3xl space-y-4">
          <h2 className="text-lg font-semibold">Sub categories and items</h2>
          <p className="text-sm text-slate-600">
            On the portal&apos;s form a requester picks the category, then one of its sub categories, then an item: Issue type on an incident, Requested service on a service request. A switched-off value is no longer offered; requests that have it keep it.
          </p>
          <RowsForm action={saveList.bind(null, category.id, "sub", category.id)} level="sub" rows={category.subCategories} />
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
                      {i.name} {i.kind ? <Badge color="#64748b">{KIND_LABEL[i.kind]}</Badge> : null} {!i.isActive ? <Badge color="#94a3b8">Inactive</Badge> : null}
                    </span>
                    <span className="flex gap-1">
                      <ConfirmButton action={toggleChild.bind(null, category.id, "item", i.id)} label={i.isActive ? "Deactivate" : "Activate"} variant="ghost" />
                      <ConfirmButton action={deleteChild.bind(null, category.id, "item", i.id)} label="Delete" variant="ghost" confirm={`Delete ${i.name}?`} />
                    </span>
                  </li>
                ))}
              </ul>
              <RowsForm action={saveList.bind(null, category.id, "item", s.id)} level="item" rows={s.items} />
              <ActionForm action={addItem.bind(null, category.id, s.id)} submitLabel="Add item" className="mt-3 flex flex-wrap items-end gap-2">
                <Field label="New item" name="name">
                  <Input name="name" className="w-56" />
                  <FieldError name="name" />
                </Field>
                <Field label="Offered on" name="kind">
                  <Select name="kind" options={KIND_OPTIONS} defaultValue="" />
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

      {category && fields.length ? (
        <section className="mt-10 max-w-3xl space-y-4">
          <h2 className="text-lg font-semibold">Choices for this category</h2>
          {fields.map((f) => (
            <Card key={f.id} className="p-4">
              <ActionForm action={saveFieldChoices.bind(null, category.id, f.id)} submitLabel={`Save ${f.label}`} className="space-y-3">
                <Field label={f.label} name="choices" id={`choices_${f.key}`} hint="One per line, in the order they are offered. A new one is added to the field; one taken out is only no longer offered here. With none, the field is not shown for this category.">
                  <Textarea id={`choices_${f.key}`} name="choices" rows={Math.min(14, Math.max(4, f.choices.length + 1))} defaultValue={f.choices.join("\n")} />
                  <FieldError name="choices" />
                </Field>
                <p className="text-sm">
                  <Link href={`/admin/custom-fields/${f.id}`} className="text-indigo-700 hover:underline">
                    Rename a choice in every category
                  </Link>
                </p>
              </ActionForm>
            </Card>
          ))}
        </section>
      ) : null}
    </div>
  );
}
