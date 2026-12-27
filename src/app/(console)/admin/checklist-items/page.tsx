import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { INPUT_LABELS } from "@/lib/checklist-items";
import { db } from "@/lib/db";
import { importItemsAction, saveItemAction } from "./actions";
import { ItemFields } from "./item-fields";

export default async function ChecklistItemsPage() {
  await requireAdmin("admin.templates");
  const items = await db.checklistItemDef.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { uses: true } } } });
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/admin/work-templates", label: "Checklists and task templates" }}
        title="Checklist items"
        description="The items checklists are built from. A checklist uses an item by reference: editing it here changes every checklist that has it. Checklists already on requests keep theirs."
      />
      <Table head={["Item name", "Additional input", "Checklists"]} empty="No checklist items yet.">
        {items.map((i) => (
          <tr key={i.id}>
            <Td>
              <Link href={`/admin/checklist-items/${i.id}`} className="font-medium text-indigo-700 hover:underline">
                {i.name}
              </Link>
            </Td>
            <Td>
              {INPUT_LABELS[i.inputType]}
              {i.options.length ? <span className="text-xs text-slate-500"> ({i.options.join(", ")})</span> : null}
            </Td>
            <Td className="tabular-nums">{i._count.uses}</Td>
          </tr>
        ))}
      </Table>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-3 font-semibold">New checklist item</h2>
          <ActionForm action={saveItemAction.bind(null, null)} submitLabel="Add item">
            <ItemFields />
          </ActionForm>
        </Card>
        <Card className="p-4">
          <h2 className="mb-1 font-semibold">Import from CSV</h2>
          <p className="mb-3 text-sm text-slate-600">
            Columns: item name, additional input (none, text, numeric or radio) and, for radio items, the options separated by &quot;|&quot;. A first row
            naming the columns is skipped; names already in the library are left as they are.
          </p>
          <ActionForm action={importItemsAction} submitLabel="Import">
            <Field label="CSV file" name="file">
              <input id="file" name="file" type="file" accept=".csv,text/csv" className="block text-sm" />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}
