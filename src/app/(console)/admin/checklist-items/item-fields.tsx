import { FieldError } from "@/components/action-form";
import { Field, Input, Textarea } from "@/components/ui";
import { INPUT_LABELS, type InputType } from "@/lib/checklist-items";

/** Name, additional input and (for radio buttons) the options of a library item. */
export function ItemFields({ item }: { item?: { name: string; inputType: InputType; options: string[] } }) {
  return (
    <>
      <Field label="Item name" name="name">
        <Input name="name" defaultValue={item?.name} maxLength={300} />
        <FieldError name="name" />
      </Field>
      <fieldset className="mb-3">
        <legend className="mb-1 text-sm font-medium text-slate-700">Additional input</legend>
        <div role="radiogroup" aria-label="Additional input" className="flex flex-wrap gap-x-5 gap-y-1 text-[0.8667rem] text-slate-700">
          {(Object.keys(INPUT_LABELS) as InputType[]).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="radio" name="inputType" value={k} defaultChecked={(item?.inputType ?? "NONE") === k} />
              {INPUT_LABELS[k]}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Options" name="options" hint="For a radio button: one option per line, 2 to 20.">
        <Textarea name="options" rows={4} defaultValue={item?.options.join("\n") ?? ""} />
        <FieldError name="options" />
      </Field>
    </>
  );
}
