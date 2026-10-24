import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { LOOKUPS } from "@/lib/lookups";
import { deleteLookup, saveLookup } from "../actions";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { ProductTypeFields } from "./type-fields";
import { AssociatedVendors, VendorPriceList } from "./vendor-items";

/** Flags that start ticked on a new row (a new value is active, a new absence type is leave). */
const NEW_ROW_CHECKED = new Set(["isActive", "isLeave"]);

export default async function LookupEdit({ params, searchParams }: PageProps<"/admin/lookups/[kind]/[id]">) {
  const { kind, id } = await params;
  const sp = await searchParams;
  const config = LOOKUPS[kind];
  if (!config) notFound();
  await requireAdmin(config.area);
  const isNew = id === "new";
  const row = isNew ? null : await config.delegate().findUnique({ where: { id } });
  if (!isNew && !row) notFound();

  const val = (name: string) => (row?.[name] == null ? undefined : String(row[name]));
  const refOptions = Object.fromEntries(
    await Promise.all(config.fields.filter((f) => f.type === "ref").map(async (f) => [f.name, f.type === "ref" ? await f.load() : []] as const)),
  );

  return (
    <div>
      <PageHeader back={{ href: `/admin/lookups/${kind}`, label: config.title }}
        title={isNew ? `New ${config.singular}` : `Edit ${config.singular}`}
        actions={
          !isNew ? (
            <ConfirmButton
              action={deleteLookup.bind(null, kind, id)}
              label="Delete"
              variant="danger"
              confirm={`Delete this ${config.singular}?`}
            />
          ) : null
        }
      />
      <ActionForm action={saveLookup.bind(null, kind, isNew ? null : id)}>
        {config.fields.map((f) => {
          if (f.type === "checkbox") {
            return (
              <div key={f.name}>
                <Checkbox name={f.name} label={f.label} defaultChecked={row ? Boolean(row[f.name]) : NEW_ROW_CHECKED.has(f.name)} />
                {f.hint ? <p className="mt-1 text-xs text-slate-500">{f.hint}</p> : null}
              </div>
            );
          }
          return (
            <Field key={f.name} label={f.label} name={f.name} hint={f.hint}>
              {f.type === "textarea" ? (
                <Textarea name={f.name} defaultValue={val(f.name)} />
              ) : f.type === "select" ? (
                <Select name={f.name} options={f.options} defaultValue={val(f.name)} />
              ) : f.type === "ref" ? (
                <Select
                  name={f.name}
                  options={
                    val(f.name) && !(refOptions[f.name] ?? []).some((o) => o.value === val(f.name))
                      ? [...(refOptions[f.name] ?? []), { value: String(val(f.name)), label: "(inactive or removed value, kept)" }]
                      : (refOptions[f.name] ?? [])
                  }
                  placeholder="— None —"
                  defaultValue={val(f.name) ?? ""}
                />
              ) : f.type === "color" ? (
                <Input name={f.name} type="color" defaultValue={val(f.name) ?? "#64748b"} className="h-10 w-20 p-1" />
              ) : f.type === "money" ? (
                <Input name={f.name} inputMode="decimal" defaultValue={val(f.name)} className="w-40" />
              ) : f.type === "number" ? (
                <Input name={f.name} type="number" min={f.min ?? 0} defaultValue={val(f.name) ?? "0"} />
              ) : (
                <Input name={f.name} defaultValue={val(f.name)} required={f.required} />
              )}
              <FieldError name={f.name} />
            </Field>
          );
        })}
        {config.recordModule ? <RecordFieldInputs defs={await recordFieldDefs(config.recordModule)} values={row?.customFields} /> : null}
      </ActionForm>
      {/* Vendors' prices: on a product or service, and listed on the vendor. */}
      {!isNew && (kind === "products" || kind === "services") ? (
        <AssociatedVendors item={kind === "products" ? { productId: id } : { serviceId: id }} edit={typeof sp.vendorItem === "string" ? sp.vendorItem : undefined} base={`/admin/lookups/${kind}/${id}`} />
      ) : null}
      {!isNew && kind === "vendors" ? <VendorPriceList vendorId={id} /> : null}
      {!isNew && kind === "product-types" ? <ProductTypeFields productTypeId={id} /> : null}
    </div>
  );
}
