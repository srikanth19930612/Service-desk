import { redirect } from "next/navigation";
import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter, FormScreen } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { mayRaiseChanges, raiseOptions } from "@/lib/portal-changes";
import { raisePortalChange } from "../actions";

/**
 * Phase 364: the portal's short form for a change: what, why and when. Everything else (the
 * workflow, the first stage and status, who works on it) is the service desk's. Refused without
 * the right, by its address too; the action checks the same.
 */
export default async function PortalRaiseChange() {
  const user = await requireUser();
  if (!mayRaiseChanges(user)) redirect("/forbidden");
  const { types, reasons } = await raiseOptions();
  return (
    <FormScreen title="Raise a change" subtitle="Tell the service desk what should change, why and when. They plan it from there." back="/portal/changes">
      <ActionForm action={raisePortalChange} className="sd-form max-w-3xl space-y-4" hideSubmit hideMessages>
        <Field label="Title" name="title">
          <Input name="title" maxLength={250} required aria-required />
          <FieldError name="title" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={6} />
          <FieldError name="description" />
        </Field>
        <Field label="Change type" name="changeTypeId">
          <Select name="changeTypeId" options={types.map((t) => ({ value: t.id, label: t.name }))} placeholder="— Select —" defaultValue="" />
          <FieldError name="changeTypeId" />
        </Field>
        <Field label="Reason for change" name="reasonId">
          <Select name="reasonId" options={reasons.map((r) => ({ value: r.id, label: r.name }))} placeholder="— Select —" defaultValue="" />
          <FieldError name="reasonId" />
        </Field>
        <Field label="Planned start" name="scheduledStart" hint="Optional: when you would like it to start.">
          <Input name="scheduledStart" type="datetime-local" className="w-64" />
          <FieldError name="scheduledStart" />
        </Field>
        <Field label="Planned end" name="scheduledEnd" hint="Optional.">
          <Input name="scheduledEnd" type="datetime-local" className="w-64" />
          <FieldError name="scheduledEnd" />
        </Field>
        <FormMessages />
        <FormFooter>
          <SubmitButton label="Raise change" />
          <ButtonLink href="/portal/changes" variant="secondary">
            Cancel
          </ButtonLink>
        </FormFooter>
      </ActionForm>
    </FormScreen>
  );
}
