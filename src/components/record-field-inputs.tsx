import { CustomFieldInputs, CustomFieldValues } from "@/components/custom-field-inputs";
import type { RecordFieldModule } from "@/generated/prisma/client";
import { FORM_MARKER, recordFieldDefs, TYPE_MARKER } from "@/lib/record-fields";
import { formFieldsFor, parseValues, type CustomFieldDef } from "@/lib/requests/custom-fields";

/**
 * Additional fields on a problem, change, release or asset form. The hidden marker tells the
 * action that the form showed these fields, so their values (and mandatory ones) apply.
 */
export function RecordFieldInputs({ defs, values, typeId, idPrefix }: { defs: CustomFieldDef[]; values?: unknown; typeId?: string; idPrefix?: string }) {
  const fields = formFieldsFor(defs, "console");
  if (fields.length === 0) return null;
  return (
    <fieldset className="min-w-0 space-y-3 rounded-md border border-slate-200 p-4">
      <legend className="px-1 text-sm font-medium text-slate-700">Additional fields</legend>
      <input type="hidden" name={FORM_MARKER} value="1" />
      {typeId ? <input type="hidden" name={TYPE_MARKER} value={typeId} /> : null}
      <CustomFieldInputs fields={fields} values={parseValues(values)} idPrefix={idPrefix} />
    </fieldset>
  );
}

/** The set additional-field values of a record, or nothing when none are set. */
export async function RecordFieldValues({ module, values, defs: given }: { module: RecordFieldModule; values: unknown; defs?: CustomFieldDef[] }) {
  const defs = given ?? (await recordFieldDefs(module));
  const stored = parseValues(values);
  if (!defs.some((d) => stored[d.key] !== undefined)) return null;
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4" aria-label="Additional fields">
      <h2 className="mb-2 text-sm font-semibold text-slate-700">Additional fields</h2>
      <CustomFieldValues defs={defs} values={stored} />
    </section>
  );
}
