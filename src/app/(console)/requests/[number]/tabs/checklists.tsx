import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Select } from "@/components/ui";
import { db } from "@/lib/db";
import { parseItems } from "@/lib/requests/checklists";
import { formatDateTime } from "@/lib/time";
import { addChecklistAction, checklistItemAction, removeChecklistAction } from "../tool-actions";

export async function ChecklistsTab({ requestId, canEdit, timeZone }: { requestId: string; canEdit: boolean; timeZone?: string }) {
  const [checklists, templates] = await Promise.all([
    db.requestChecklist.findMany({ where: { requestId }, orderBy: { createdAt: "asc" } }),
    canEdit ? db.checklistTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  return (
    <div className="space-y-4">
      {checklists.length === 0 ? <p className="text-sm text-slate-500">No checklists on this request.</p> : null}
      {checklists.map((c) => {
        const items = parseItems(c.items);
        const done = items.filter((i) => i.done).length;
        return (
          <Card key={c.id} className="p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-semibold">
                {c.name} <span className="text-sm font-normal text-slate-500">({done}/{items.length})</span>
              </h2>
              {canEdit ? <ConfirmButton action={removeChecklistAction.bind(null, requestId, c.id)} label="Remove" variant="ghost" confirm="Remove this checklist?" /> : null}
            </div>
            <ul className="space-y-1">
              {items.map((item, index) => (
                <li key={index} className="flex flex-wrap items-center gap-2 text-sm">
                  {canEdit ? (
                    <ConfirmButton action={checklistItemAction.bind(null, requestId, c.id, index, !item.done)} label={item.done ? "Undo" : "Done"} variant={item.done ? "ghost" : "secondary"} />
                  ) : null}
                  <span className={item.done ? "text-slate-500 line-through" : ""}>{item.text}</span>
                  {item.done && item.doneAt ? (
                    <span className="text-xs text-slate-400">
                      {item.doneBy} · {formatDateTime(new Date(item.doneAt), timeZone)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
      {canEdit && templates.length ? (
        <Card className="p-4">
          <ActionForm action={addChecklistAction.bind(null, requestId)} submitLabel="Add checklist" className="flex flex-wrap items-end gap-3">
            <Field label="Checklist" name="templateId" id="checklist-template">
              <Select id="checklist-template" name="templateId" placeholder="— Choose —" options={templates.map((t) => ({ value: t.id, label: t.name }))} />
              <FieldError name="templateId" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
