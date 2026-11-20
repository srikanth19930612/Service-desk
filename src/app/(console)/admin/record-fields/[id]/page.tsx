import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { RECORD_MODULES } from "@/lib/record-fields";
import { CUSTOM_FIELD_TYPE_LABEL } from "@/lib/requests/custom-field-labels";
import { parseOptions } from "@/lib/requests/custom-fields";
import { saveRecordField } from "../actions";

export default async function RecordFieldEdit({ params, searchParams }: PageProps<"/admin/record-fields/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const [row, ciTypes, productTypes] = await Promise.all([
    isNew ? null : db.recordField.findUnique({ where: { id }, include: { ciType: { select: { name: true } }, productType: { select: { name: true } } } }),
    db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.productType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!isNew && !row) notFound();
  const sp = await searchParams;
  const asked = sp.module;
  const mod = RECORD_MODULES.find((m) => m.module === (row?.module ?? asked)) ?? RECORD_MODULES[0];
  const optionText = parseOptions(row?.options)
    .map((o) => `${o.key}: ${o.label}`)
    .join("\n");

  return (
    <div>
      <PageHeader back={{ href: `/admin/record-fields?module=${mod.module}`, label: `Additional fields: ${mod.label}` }}
        title={isNew ? `New ${mod.singular} field` : row!.label}
        description={isNew ? undefined : "Fields are never deleted, so stored values stay readable. Make a field inactive to stop using it."}
      />
      <ActionForm action={saveRecordField.bind(null, isNew ? null : id, mod.module)}>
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
          </Field>
          {mod.module === "CI" ? (
            <Field label="CI type" name="ciTypeId" hint={isNew ? "Also shown for its sub-types. Cannot change later." : "Fixed once created."}>
              {isNew ? <Select name="ciTypeId" placeholder="— Choose —" options={ciTypes.map((t) => ({ value: t.id, label: t.name }))} /> : <Input name="ciTypeShown" value={row?.ciType?.name ?? "—"} disabled />}
              <FieldError name="ciTypeId" />
            </Field>
          ) : null}
          {mod.module === "ASSET" ? (
            <Field label="Product type" name="productTypeId" hint={isNew ? "The field shows on assets of this type only; none shows it on every asset. Cannot change later." : "Fixed once created."}>
              {isNew ? (
                <Select
                  name="productTypeId"
                  placeholder="— Every asset —"
                  defaultValue={typeof sp.productType === "string" ? sp.productType : ""}
                  options={productTypes.map((t) => ({ value: t.id, label: t.name }))}
                />
              ) : (
                <Input name="productTypeShown" value={row?.productType?.name ?? "Every asset"} disabled />
              )}
              <FieldError name="productTypeId" />
            </Field>
          ) : null}
        </div>
        <Field label="Options (pick lists only)" name="options" hint="One per line. Write key: Label to choose the stored key; a plain label gets a key made for it.">
          <Textarea name="options" rows={6} defaultValue={optionText} className="font-mono" />
          <FieldError name="options" />
        </Field>
        <Field label="Help text" name="helpText">
          <Input name="helpText" defaultValue={row?.helpText ?? ""} maxLength={300} />
        </Field>
        <div className="space-y-2">
          <Checkbox name="required" label="Mandatory on the form (automation and section saves are not held up by it)" defaultChecked={row?.required ?? false} />
          {/* Phase 252: whether it is erased when the person is anonymized is set in Privacy settings. */}
          {mod.module === "USER" ? <Checkbox name="holdsPii" label="Holds personally identifiable information (PII)" defaultChecked={row?.holdsPii ?? false} /> : null}
          <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
        </div>
      </ActionForm>
    </div>
  );
}
