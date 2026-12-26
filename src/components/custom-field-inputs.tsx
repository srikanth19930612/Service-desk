import { CheckList } from "@/components/check-list";
import { FieldError } from "@/components/action-form";
import { RequiredMark } from "@/components/form-rules-runner";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { choicesFor } from "@/lib/requests/category-choices";
import { CUSTOM_PREFIX, formatCustomValue, parseOptions, removedChoices, type CustomFieldDef, type CustomValues } from "@/lib/requests/custom-fields";

type Def = Pick<CustomFieldDef, "key" | "label" | "type" | "options" | "helpText" | "categoryChoices"> & { required: boolean; hidden?: boolean };
/** Phase 490: the category picked on the request form, and the one the request was stored with (for fields whose choices follow it). */
type FormCategory = { id: string; stored: string };

/**
 * Inputs for custom fields, named `cf.<key>`. Pass the fields from formFieldsFor(); hidden ones start hidden.
 * `idPrefix` keeps element ids unique when one page shows several forms with the same fields.
 */
export function CustomFieldInputs({ fields, values = {}, idPrefix = "", category }: { fields: Def[]; values?: CustomValues; idPrefix?: string; category?: FormCategory }) {
  if (fields.length === 0) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((f) => (
        <CustomFieldInput key={f.key} f={f} values={values} idPrefix={idPrefix} category={category} />
      ))}
    </div>
  );
}

/**
 * One custom field's input (a form layout may place it on its own); wide ones span two columns.
 * Phase 490: on the request form a field whose choices follow the category offers the picked
 * category's; its list is drawn afresh when the category changes, and it is hidden where there are none. The
 * stored value stays a choice only while the category is the stored one.
 */
export function CustomFieldInput({ f, values = {}, idPrefix = "", category }: { f: Def; values?: CustomValues; idPrefix?: string; category?: FormCategory }) {
  if (!category || !f.categoryChoices) return <OneInput f={f} values={values} idPrefix={idPrefix} />;
  const offered = choicesFor(f, category.id);
  const kept = category.id === category.stored ? values : {};
  const none = !offered.length && !removedChoices({ type: f.type, options: offered }, kept[f.key]).length;
  return (
    <div hidden={none} className={f.type === "MULTI_SELECT" ? "sm:col-span-2" : undefined}>
      <OneInput listKey={category.id} f={{ ...f, options: offered }} all={f.options} values={kept} idPrefix={idPrefix} />
    </div>
  );
}

/** `listKey`: a new one draws the choices afresh (nothing picked), leaving the wrapper form rules act on. */
function OneInput({ f, all, values, idPrefix, listKey }: { f: Def; all?: unknown; values: CustomValues; idPrefix: string; listKey?: string }) {
  const name = `${CUSTOM_PREFIX}${f.key}`;
  const id = `${idPrefix}${name}`;
  const label = (
    <>
      {f.label}
      <RequiredMark required={f.required} />
    </>
  );
  const v = values[f.key];
  const wide = f.type === "TEXTAREA" || f.type === "MULTI_SELECT";
  const hint = f.helpText ?? undefined;
  // Phase 285: the record's values whose option was removed from the field since stay choices here,
  // selected, so saving the form keeps them until someone picks otherwise.
  const choices = [...parseOptions(f.options).map((o) => ({ value: o.key, label: o.label })), ...removedChoices(f, v).map((k) => ({ value: k, label: `${parseOptions(all).find((o) => o.key === k)?.label ?? k} (removed)` }))];
  return (
    <div key={f.key} className={wide ? "sm:col-span-2" : undefined} data-rule-field={name} hidden={f.hidden}>
      {f.type === "CHECKBOX" ? (
        <div className="pt-6">
          <Checkbox id={id} name={name} label={label} defaultChecked={v === true} />
          {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
          <FieldError name={name} />
        </div>
      ) : (
        <Field label={label} name={name} id={id} hint={hint}>
          {f.type === "TEXTAREA" ? (
            <Textarea id={id} name={name} rows={4} defaultValue={typeof v === "string" ? v : ""} maxLength={10_000} />
          ) : f.type === "SELECT" ? (
            <Select key={listKey} id={id} name={name} placeholder="Choose…" options={choices} defaultValue={typeof v === "string" ? v : ""} />
          ) : f.type === "MULTI_SELECT" ? (
            <CheckList key={listKey} id={id} name={name} label={f.label} options={choices} defaultValue={Array.isArray(v) ? v : []} />
          ) : (
            <Input
              id={id}
              name={name}
              type={f.type === "NUMBER" ? "number" : f.type === "DATE" ? "date" : "text"}
              step={f.type === "NUMBER" ? "any" : undefined}
              maxLength={f.type === "TEXT" ? 500 : undefined}
              defaultValue={v === undefined ? "" : String(v)}
            />
          )}
          <FieldError name={name} />
        </Field>
      )}
    </div>
  );
}

/** Read-only list of the values that are set. */
export function CustomFieldValues({ defs, values }: { defs: CustomFieldDef[]; values: CustomValues }) {
  const shown = defs.map((d) => ({ d, text: formatCustomValue(d, values[d.key]) })).filter((x) => x.text);
  if (shown.length === 0) return null;
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {shown.map(({ d, text }) => (
        <div key={d.key}>
          <dt className="text-xs text-slate-500">{d.label}</dt>
          <dd className="whitespace-pre-wrap">{text}</dd>
        </div>
      ))}
    </dl>
  );
}
