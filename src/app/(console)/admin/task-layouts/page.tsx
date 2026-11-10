import Link from "next/link";
import { Star } from "lucide-react";
import { ActionForm, FieldError } from "@/components/action-form";
import { Button, ButtonLink, Card, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { listTaskLayouts, STANDARD_LAYOUT_NAME } from "@/lib/tasks/layout-store";
import { copyTaskLayoutAction } from "./actions";

export default async function TaskLayoutsPage() {
  await requireAdmin("admin.templates");
  const rows = await listTaskLayouts();
  // What a copy can start from: the standard arrangement while no default is saved, then each layout.
  const sources = [...(rows.some((r) => r.isDefault) ? [] : [{ value: "standard", label: STANDARD_LAYOUT_NAME }]), ...rows.map((r) => ({ value: r.id, label: r.name }))];
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader
        title="Task layouts"
        description="How task forms are arranged: their fields in sections. A task added from a template uses the template's layout; every other request, problem, change, release and project task, and every standalone activity, the default one."
        actions={<ButtonLink href="/admin/task-layouts/new">New task layout</ButtonLink>}
      />
      <Table head={["Name", "Associated task templates", ""]}>
        {rows.some((r) => r.isDefault) ? null : (
          <tr>
            <Td>
              <Link href="/admin/task-layouts/standard" className="font-medium text-indigo-700 hover:underline">
                {STANDARD_LAYOUT_NAME}
              </Link>
              <div className="text-xs text-slate-500">The standard arrangement, used until another default is saved.</div>
            </Td>
            <Td>—</Td>
            <Td>
              <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden /> Default
              </span>
            </Td>
          </tr>
        )}
        {rows.map((r) => (
          <tr key={r.id}>
            <Td>
              <Link href={`/admin/task-layouts/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
              {r.comments ? <div className="text-xs text-slate-500">{r.comments}</div> : null}
            </Td>
            <Td>{r._count.templates}</Td>
            <Td>
              {r.isDefault ? (
                <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden /> Default
                </span>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      <Card className="p-4">
        <h2 className="font-semibold">Copy a layout</h2>
        <p className="mb-3 text-sm text-slate-600">A copy of a layout&apos;s sections and fields, to change on its own. It is never the default.</p>
        <ActionForm action={copyTaskLayoutAction} hideSubmit className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Copy layout from" name="from">
              <Select name="from" options={sources} />
              <FieldError name="from" />
            </Field>
            <Field label="Copy as" name="name" hint="Left blank, the copy is named after the layout it copies.">
              <Input name="name" maxLength={100} placeholder="Name of the copy" />
              <FieldError name="name" />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" name="then" value="list">
              Copy
            </Button>
            <Button type="submit" name="then" value="edit" variant="secondary">
              Copy and edit
            </Button>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
