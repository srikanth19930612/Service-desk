import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { CUSTOM_FIELD_TYPE_LABEL } from "@/lib/requests/custom-field-labels";
import { parseCategoryChoices } from "@/lib/requests/category-choices";
import { parseOptions } from "@/lib/requests/custom-fields";
import { saveCustomField } from "../actions";

export default async function CustomFieldEdit({ params }: PageProps<"/admin/custom-fields/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const row = isNew ? null : await db.customField.findUnique({ where: { id } });
  if (!isNew && !row) notFound();
  const optionText = parseOptions(row?.options)
    .map((o) => `${o.key}: ${o.label}`)
    .join("\n");

  return (
    <div>
      <PageHeader back={{ href: "/admin/custom-fields", label: "Additional request fields" }}
        title={isNew ? "New field" : row!.label}
        description={isNew ? undefined : "Fields are never deleted, so stored values stay readable. Make a field inactive to stop using it."}
      />
      <ActionForm action={saveCustomField.bind(null, isNew ? null : id)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Label" name="label">
            <Input name="label" defaultValue={row?.label} maxLength={120} />
            <FieldError name="label" />
          </Field>
          <Field label="Key" name="key" hint={isNew ? "Optional; made from the label. Cannot change later." : "Fixed once created."}>
            <Input name="key" defaultValue={row?.key} disabled={!isNew} className="font-mono" maxLength={40} />
            <FieldError name="key" />
          </Field>
          <Field label="Type" name="type">
            <Select
              name="type"
              defaultValue={row?.type ?? "TEXT"}
              disabled={!isNew}
              options={Object.entries(CUSTOM_FIELD_TYPE_LABEL).map(([value, label]) => ({ value, label }))}
            />
            {!isNew ? <input type="hidden" name="type" value={row!.type} /> : null}
            <FieldError name="type" />
          </Field>
          <Field label="Order" name="sortOrder">
            <Input name="sortOrder" type="number" min={0} defaultValue={row?.sortOrder ?? 0} />
            <FieldError name="sortOrder" />
          </Field>
        </div>
        <Field label="Options (pick lists only)" name="options" hint="One per line. Write key: Label to choose the stored key; a plain label gets a key made for it.">
          <Textarea name="options" rows={6} defaultValue={optionText} className="font-mono" />
          <FieldError name="options" />
        </Field>
        <Field label="Help text" name="helpText">
          <Input name="helpText" defaultValue={row?.helpText ?? ""} maxLength={300} />
          <FieldError name="helpText" />
        </Field>
        <div className="space-y-2">
          <Checkbox name="required" label="Mandatory" defaultChecked={row?.required ?? false} />
          <Checkbox name="showInPortal" label="Show to requesters in the self-service portal" defaultChecked={row?.showInPortal ?? false} />
          <Checkbox name="portalPlacedOnly" label="On the portal, only on forms whose requester view places it" defaultChecked={row?.portalPlacedOnly ?? false} />
          <Checkbox name="followsCategory" label="Choices follow the request's category (pick lists; set them in Setup > Categories)" defaultChecked={Boolean(parseCategoryChoices(row?.categoryChoices))} />
          {/* Phase 252: whether it is erased when the requester is anonymized is set in Privacy settings. */}
          <Checkbox name="holdsPii" label="Holds personally identifiable information (PII)" defaultChecked={row?.holdsPii ?? false} />
          <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
        </div>
      </ActionForm>
    </div>
  );
}
