import { FieldError } from "@/components/action-form";
import { RequiredMark } from "@/components/form-rules-runner";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { CUSTOM_PREFIX, formatCustomValue, parseOptions, removedChoices, type CustomFieldDef, type CustomValues } from "@/lib/requests/custom-fields";

type Def = Pick<CustomFieldDef, "key" | "label" | "type" | "options" | "helpText"> & { required: boolean; hidden?: boolean };

/**
 * Inputs for custom fields, named `cf.<key>`. Pass the fields from formFieldsFor(); hidden ones start hidden.
 * `idPrefix` keeps element ids unique when one page shows several forms with the same fields.
 */
export function CustomFieldInputs({ fields, values = {}, idPrefix = "" }: { fields: Def[]; values?: CustomValues; idPrefix?: string }) {
  if (fields.length === 0) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((f) => (
        <CustomFieldInput key={f.key} f={f} values={values} idPrefix={idPrefix} />
      ))}
    </div>
  );
}

/** One custom field's input (a form layout may place it on its own); wide ones span two columns. */
export function CustomFieldInput({ f, values = {}, idPrefix = "" }: { f: Def; values?: CustomValues; idPrefix?: string }) {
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
  const choices = [...parseOptions(f.options).map((o) => ({ value: o.key, label: o.label })), ...removedChoices(f, v).map((k) => ({ value: k, label: `${k} (removed)` }))];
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
            <Select id={id} name={name} placeholder="Choose…" options={choices} defaultValue={typeof v === "string" ? v : ""} />
          ) : f.type === "MULTI_SELECT" ? (
            <select
              id={id}
              name={name}
              multiple
              defaultValue={Array.isArray(v) ? v : []}
              className="mt-1 block h-28 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
            >
              {choices.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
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
