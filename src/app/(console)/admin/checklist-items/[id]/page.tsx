import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton } from "@/components/action-form";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteItemAction, saveItemAction } from "../actions";
import { ItemFields } from "../item-fields";

export default async function ChecklistItemPage({ params }: PageProps<"/admin/checklist-items/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const item = await db.checklistItemDef.findUnique({
    where: { id },
    include: { uses: { include: { template: { select: { name: true } } }, orderBy: { template: { name: "asc" } } } },
  });
  if (!item) notFound();
  const used = item.uses.map((u) => u.template.name);
  return (
    <div className="max-w-2xl">
      <PageHeader
        back={{ href: "/admin/checklist-items", label: "Checklist items" }}
        title={item.name}
        actions={
          <ConfirmButton
            action={deleteItemAction.bind(null, item.id)}
            label="Delete"
            variant="danger"
            confirm={`Delete this item? ${used.length ? `It leaves ${used.length} checklist${used.length === 1 ? "" : "s"}. ` : ""}Checklists already on requests keep it.`}
          />
        }
      />
      <p className="mb-4 text-sm text-slate-600">
        {used.length ? `Used in: ${used.join(", ")}. Changes here show in each of them.` : "Not used in any checklist yet."}
      </p>
      <ActionForm action={saveItemAction.bind(null, item.id)} submitLabel="Save">
        <ItemFields item={item} />
      </ActionForm>
    </div>
  );
}
