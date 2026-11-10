import Link from "next/link";
import { notFound } from "next/navigation";
import { SortableTable } from "@/components/sortable-table";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { recordFieldDefs } from "@/lib/record-fields";
import { DEFAULT_TASK_LAYOUT, MAX_SECTIONS, parseTaskLayout, TASK_LAYOUT_FIELDS } from "@/lib/tasks/layout";
import { STANDARD_LAYOUT_NAME } from "@/lib/tasks/layout-store";
import { NewFieldCard } from "@/components/new-field-card";
import { addTaskFieldAction, deleteTaskLayoutAction, saveTaskLayoutAction } from "../actions";

const cell = "h-8 rounded border border-sd-input bg-white px-2 text-[0.8667rem]";

/**
 * One task layout: name and comments, then each field's section (or not shown) and its place
 * in it, and the sections' titles. "new" adds one; "standard" is the built-in default until a
 * default is saved.
 */
export default async function TaskLayoutPage({ params }: PageProps<"/admin/task-layouts/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const standard = id === "standard";
  const isNew = id === "new";
  const row = isNew || standard ? null : await db.taskLayout.findUnique({ where: { id }, include: { templates: { orderBy: { name: "asc" }, select: { id: true, name: true } } } });
  if (!isNew && !standard && !row) notFound();
  const layout = (row ? parseTaskLayout(row.sections) : null) ?? DEFAULT_TASK_LAYOUT;
  const where = new Map(layout.sections.flatMap((s, si) => s.fields.map((f, fi) => [f as string, { section: si + 1, order: fi + 1 }] as const)));
  // The additional fields of tasks, each a row of its own: placed in a section, or (no section) left in the block.
  const customRows: (readonly [string, string])[] = (await recordFieldDefs("TASK")).map((f) => [`cf.${f.key}`, `${f.label} (additional field)`] as const);
  const allRows: readonly (readonly [string, string])[] = [...TASK_LAYOUT_FIELDS, ...customRows];
  const isDefault = standard || Boolean(row?.isDefault);
  const title = isNew ? "New task layout" : standard ? STANDARD_LAYOUT_NAME : row!.name;

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader
        back={{ href: "/admin/task-layouts", label: "Task layouts" }}
        title={title}
        description="Each field goes in one of the four sections, or is not shown; the order numbers set its place in its section. A hidden field keeps its value when a task is saved."
        actions={row && !row.isDefault ? <ConfirmButton action={deleteTaskLayoutAction.bind(null, row.id)} label="Delete" variant="danger" confirm="Delete this layout? Its templates use the default one." /> : null}
      />
      <ActionForm action={saveTaskLayoutAction.bind(null, row?.id ?? null)} submitLabel="Save layout" className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Layout name" name="name">
            <Input name="name" defaultValue={row?.name ?? (standard ? STANDARD_LAYOUT_NAME : "")} maxLength={100} />
            <FieldError name="name" />
          </Field>
          <Field label="Comments" name="comments">
            <Textarea name="comments" rows={2} maxLength={500} defaultValue={row?.comments ?? (standard ? "This layout is applied by default while creating a task" : "")} />
          </Field>
        </div>
        {isDefault ? (
          <>
            <input type="hidden" name="isDefault" value="on" />
            <p className="text-sm text-slate-600">This is the default layout. To move the default, make another layout the default.</p>
          </>
        ) : (
          <Checkbox name="isDefault" label="Make this the default layout" />
        )}
        <section className="space-y-2">
          <h2 className="font-semibold">Section titles</h2>
          <p className="text-sm text-slate-600">Optional; a section without fields is not shown.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: MAX_SECTIONS }, (_, i) => (
              <Field key={i} label={`Section ${i + 1}`} name={`title_${i + 1}`}>
                <Input name={`title_${i + 1}`} maxLength={80} defaultValue={layout.sections[i]?.title ?? (i === 1 && isNew ? "Assign Group/Owner" : "")} />
              </Field>
            ))}
          </div>
        </section>
        <section className="space-y-2">
          <h2 className="font-semibold">Fields</h2>
          <SortableTable
            head={["Field", "Section", "Order"]}
            rows={[...allRows]
              .map((f, i) => ({ f, i, at: where.get(f[0]) }))
              // Title first, then the layout's order (section, then place), fields not shown last.
              .sort((a, b) => (a.f[0] === "title" ? -1 : b.f[0] === "title" ? 1 : 0) || (a.at ? 0 : 1) - (b.at ? 0 : 1) || (a.at && b.at ? a.at.section - b.at.section || a.at.order - b.at.order : 0) || a.i - b.i)
              .map(({ f: [key, label], at }) => ({
                key,
                label,
                locked: key === "title",
                cells: [
                  label,
                  key === "title" ? (
                    <span className="text-xs text-slate-500">Section 1, always first</span>
                  ) : (
                    <select name={`section_${key}`} aria-label={`Section of ${label}`} defaultValue={at ? String(at.section) : ""} data-group="section" className={cell}>
                      <option value="">{key.startsWith("cf.") ? "With the additional fields" : "Not shown"}</option>
                      {Array.from({ length: MAX_SECTIONS }, (_, i) => (
                        <option key={i} value={String(i + 1)}>
                          Section {i + 1}
                        </option>
                      ))}
                    </select>
                  ),
                  key === "title" ? null : <input type="number" min={1} name={`order_${key}`} aria-label={`Order of ${label}`} defaultValue={at?.order ?? ""} data-order className={`${cell} w-20`} />,
                ],
              }))}
          />
        </section>
      </ActionForm>
      <NewFieldCard action={addTaskFieldAction.bind(null, id)} idPrefix="tf" />
      {row ? (
        <section className="space-y-2">
          <h2 className="font-semibold">Associated task templates</h2>
          {row.templates.length ? (
            <ul className="list-inside list-disc text-sm">
              {row.templates.map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/work-templates/task-${t.id}`} className="text-indigo-700 hover:underline">
                    {t.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">{row.isDefault ? "Every task without a template layout of its own." : "None yet: choose this layout on a task template."}</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
