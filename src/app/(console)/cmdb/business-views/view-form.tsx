import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { CiPicker, type PickedCi } from "@/components/ci-picker";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Textarea } from "@/components/ui";

/** New and edit forms of a business view. The base CI is picked once, when the view is made. */
export function BusinessViewForm({
  action,
  values,
  base,
  submitLabel,
  cancelHref,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  values: { name?: string; description?: string | null };
  /** `fixed`: an existing view, whose base CI is shown but cannot change. */
  base: { fixed: boolean; ci: PickedCi | null };
  submitLabel: string;
  cancelHref: string;
}) {
  return (
    <ActionForm action={action} className="sd-form max-w-3xl space-y-4" hideSubmit hideMessages>
      <div className="field">
        <label id="baseCiId-label" htmlFor="baseCiId-input" className="field-label block text-[0.8125rem] font-semibold text-sd-text">
          Base CI
        </label>
        <div className="field-control min-w-0">
          {base.fixed ? (
            <p id="baseCiId-input" className="mt-1 text-[0.875rem] text-sd-text">
              {base.ci ? `${base.ci.name} (${base.ci.type})` : "—"}
            </p>
          ) : (
            <CiPicker id="baseCiId-input" name="baseCiId" label="Base CI" initial={base.ci ? [base.ci] : []} />
          )}
          <FieldError name="baseCiId" />
          <p className="mt-1 text-xs text-sd-muted">{base.fixed ? "To draw around another CI, make a new business view." : "The view starts from this CI and shows its relationships; expand others from there."}</p>
        </div>
      </div>
      <Field label="Business view name" name="name">
        <Input name="name" defaultValue={values.name ?? ""} maxLength={120} />
        <FieldError name="name" />
      </Field>
      <Field label="Description" name="description">
        <Textarea name="description" rows={3} defaultValue={values.description ?? ""} />
        <FieldError name="description" />
      </Field>
      <FormMessages />
      <FormFooter>
        <SubmitButton label={submitLabel} />
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
      </FormFooter>
    </ActionForm>
  );
}
