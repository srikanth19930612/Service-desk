import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { Button, ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";

type Opt = { value: string; label: string };
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
// Two columns of side-labelled fields, as on the reference's forms.
const grid = "grid gap-x-8 gap-y-3 lg:grid-cols-2";

export function ContractForm({
  action,
  types,
  vendors,
  parents = [],
  sites = [],
  siteIds = [],
  technicians,
  values,
  owner,
  submitLabel,
  cancelHref,
  additional,
  draftButton = false,
}: {
  /** The reference's Save Draft beside Save (a new contract, or one still a draft). */
  draftButton?: boolean;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  action: Parameters<typeof ActionForm>[0]["action"];
  types: Opt[];
  vendors: Opt[];
  /** Other contracts that can be the parent, and the sites a contract can cover. */
  parents?: Opt[];
  sites?: Opt[];
  siteIds?: string[];
  technicians: Opt[];
  values: Record<string, unknown>;
  owner: { id: string; name: string; email: string } | null;
  submitLabel: string;
  /** Where Cancel goes: the list for a new contract, the record for an existing one. */
  cancelHref: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : values[k] instanceof Date ? day(values[k] as Date) : String(values[k]));
  const notify = (values.notifyUserIds as string[] | undefined) ?? [];
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      <div className={grid}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={v("name")} />
          <FieldError name="name" />
        </Field>
        <Field label="Type" name="contractTypeId">
          <Select name="contractTypeId" options={types} placeholder="— None —" defaultValue={v("contractTypeId")} />
        </Field>
        <Field label="Vendor" name="vendorId">
          <Select name="vendorId" options={vendors} placeholder="— None —" defaultValue={v("vendorId")} />
        </Field>
        <Field label="Starts" name="startDate">
          <Input name="startDate" type="date" defaultValue={v("startDate")} />
          <FieldError name="startDate" />
        </Field>
        <Field label="Ends" name="endDate">
          <Input name="endDate" type="date" defaultValue={v("endDate")} />
          <FieldError name="endDate" />
          <label className="mt-1 flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" name="indefinite" defaultChecked={Boolean(values.id) && !values.endDate} /> No end date (indefinite term)
          </label>
        </Field>
        <Field label="Value" name="value">
          <Input name="value" inputMode="decimal" defaultValue={v("value")} />
          <FieldError name="value" />
        </Field>
        <div className="field">
          <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Owner</span>
          <div className="field-control min-w-0">
            <UserPicker name="ownerId" initial={owner} label="Owner" />
          </div>
        </div>
        <Field label="Remind this many days before it ends" name="notifyDaysBefore">
          <Input name="notifyDaysBefore" type="number" min={0} max={365} defaultValue={v("notifyDaysBefore") || "30"} />
          <FieldError name="notifyDaysBefore" />
        </Field>
        <Field label="Also remind" name="notifyUserIds" hint="The owner is always reminded.">
          <select id="notifyUserIds" name="notifyUserIds" multiple defaultValue={notify} className="mt-1 block h-24 w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem]">
            {technicians.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Emails to notify" name="emailsToNotify" hint="Addresses outside the desk, separated by commas.">
          <Input name="emailsToNotify" defaultValue={((values.emailsToNotify as string[] | undefined) ?? []).join(", ")} />
          <FieldError name="emailsToNotify" />
        </Field>
        <Field label="Raise a request this many days before it ends" name="requestBeforeDays" hint="Empty: no request.">
          <Input name="requestBeforeDays" type="number" min={0} max={365} defaultValue={v("requestBeforeDays")} />
          <FieldError name="requestBeforeDays" />
        </Field>
        <Field label="Auto-renewal" name="autoRenew">
          <label className="mt-1 flex items-center gap-2 text-[0.8667rem] text-slate-700">
            <input type="checkbox" name="autoRenew" id="autoRenew" defaultChecked={values.autoRenew === true} /> Renew automatically when it ends
          </label>
        </Field>
        <Field label="Prolongation (months)" name="prolongationMonths" hint="How long each renewal lasts.">
          <Input name="prolongationMonths" type="number" min={1} max={120} defaultValue={v("prolongationMonths")} />
          <FieldError name="prolongationMonths" />
        </Field>
        <Field label="Parent contract" name="parentId" hint="For a contract that is part of a larger agreement.">
          <Select name="parentId" options={parents} placeholder="— None —" defaultValue={v("parentId")} />
          <FieldError name="parentId" />
        </Field>
        <div className="field">
          <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Sites covered</span>
          <fieldset className="field-control min-w-0">
            <legend className="sr-only">Sites covered</legend>
            <div className="mt-1 grid max-h-32 gap-1 overflow-y-auto rounded border border-sd-input p-2 sm:grid-cols-2">
              {sites.map((s) => (
                <label key={s.value} className="flex items-center gap-2 text-[0.8667rem]">
                  <input type="checkbox" name="siteIds" value={s.value} defaultChecked={siteIds.includes(s.value)} />
                  {s.label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </div>
      <Field label="Support details" name="supportDetails" hint="What the vendor provides, contacts, response times.">
        <Textarea name="supportDetails" rows={3} defaultValue={v("supportDetails")} />
      </Field>
      <Field label="Description" name="description">
        <Textarea name="description" rows={3} defaultValue={v("description")} />
      </Field>
      {additional}
      <FormMessages />
      <FormFooter>
        <SubmitButton label={submitLabel} />
        {draftButton ? (
          <Button type="submit" name="draft" value="1" variant="secondary">
            Save Draft
          </Button>
        ) : null}
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
      </FormFooter>
    </ActionForm>
  );
}
