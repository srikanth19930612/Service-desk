import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { DESIGNER_FIELD_TYPES } from "@/lib/designer-field";
import type { FormState } from "@/lib/form";

/**
 * "New additional field" under a layout designer (the reference's "New" tab): label, type and,
 * for pick lists, the options. The page reloads with the field as a row to place, so unsaved
 * layout changes are lost; `portalOption` offers "Show to requesters" (request fields).
 */
export function NewFieldCard({ action, portalOption = false, idPrefix = "nf" }: { action: (state: FormState, formData: FormData) => Promise<FormState>; portalOption?: boolean; idPrefix?: string }) {
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <Card className="p-4">
      <h2 className="font-semibold">New additional field</h2>
      <p className="mb-3 text-sm text-slate-600">Adds a field to Setup &gt; Additional fields and lists it above, to place. Save the layout first: the page reloads.</p>
      <ActionForm action={action} submitLabel="Add field" className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Field label" name="label" id={id("label")}>
            <Input id={id("label")} name="label" maxLength={120} />
            <FieldError name="label" />
          </Field>
          <Field label="Field type" name="type" id={id("type")}>
            <Select id={id("type")} name="type" options={DESIGNER_FIELD_TYPES.map(([value, label]) => ({ value, label }))} />
            <FieldError name="type" />
          </Field>
          <Field label="Options (pick lists, one per line)" name="options" id={id("options")}>
            <Textarea id={id("options")} name="options" rows={3} />
            <FieldError name="options" />
          </Field>
          {portalOption ? (
            <div className="pt-6">
              <Checkbox name="showInPortal" label="Show to requesters in the self-service portal" />
            </div>
          ) : null}
        </div>
      </ActionForm>
    </Card>
  );
}
