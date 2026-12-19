import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { Button, ButtonLink, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import type { TopicNode } from "@/lib/solutions/topics";
import { FileDrop } from "@/components/file-drop";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { RichTextEditor } from "@/components/rich-text-editor";
import { editorHtml } from "@/lib/rich-text/text";

type Values = {
  title?: string;
  content?: string;
  /** The content's formatting (Phase 169). */
  contentHtml?: string | null;
  keywords?: string[];
  topicId?: string | null;
  isPublic?: boolean;
  reviewAt?: Date | null;
  expiresAt?: Date | null;
  sharedGroupIds?: string[];
  internalComments?: string | null;
  userGroupIds?: string[];
};

const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
// Two columns of side-labelled fields, as on the reference forms.
const grid = "grid grid-cols-1 gap-x-8 gap-y-3 lg:grid-cols-2";

export function SolutionForm({
  action,
  topics,
  values,
  showFiles,
  submitLabel,
  cancelHref,
  published = false,
  additional,
  groups = [],
  userGroups = [],
  existingFiles,
}: {
  /** Phase 317: on the Edit form, the solution's files (with Remove) instead of the New form's drop box. */
  existingFiles?: FormFile[];
  /** Technician groups the article can be shared with. */
  groups?: { value: string; label: string }[];
  /** User groups a public article can be limited to in the portal. */
  userGroups?: { value: string; label: string }[];
  /** Additional fields (RecordFieldInputs), shown before the buttons. */
  additional?: React.ReactNode;
  action: Parameters<typeof ActionForm>[0]["action"];
  topics: TopicNode[];
  values: Values;
  showFiles: boolean;
  submitLabel: string;
  /** Where Cancel goes: the list for a new article, the article for an existing one. */
  cancelHref: string;
  published?: boolean;
}) {
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      <Field label="Title" name="title">
        <Input name="title" defaultValue={values.title} maxLength={250} />
        <FieldError name="title" />
      </Field>
      <div className={grid}>
        <Field label="Topic" name="topicId">
          <Select
            name="topicId"
            options={topics.map((t) => ({ value: t.id, label: t.path }))}
            placeholder="— None —"
            defaultValue={values.topicId ?? ""}
          />
        </Field>
        <Field label="Keywords" name="keywords" hint="Comma separated; they help search.">
          <Input name="keywords" defaultValue={(values.keywords ?? []).join(", ")} />
        </Field>
      </div>
      <Field label="Solution" name="content" hint="Use a numbered list for steps.">
        <RichTextEditor name="content" rows={16} initialHtml={editorHtml(values.content, values.contentHtml)} />
        <FieldError name="content" />
      </Field>
      <Field label="Internal comments" name="internalComments" hint="For technicians only; never shown in the portal and not part of the published text.">
        <Textarea name="internalComments" rows={3} defaultValue={values.internalComments ?? ""} />
        <FieldError name="internalComments" />
      </Field>
      <div className={grid}>
        <Field label="Review by" name="reviewAt" hint="Leave empty for the default review period.">
          <Input name="reviewAt" type="date" defaultValue={day(values.reviewAt)} />
          <FieldError name="reviewAt" />
        </Field>
        <Field label="Expires on (optional)" name="expiresAt" hint="Expired articles are hidden from search.">
          <Input name="expiresAt" type="date" defaultValue={day(values.expiresAt)} />
          <FieldError name="expiresAt" />
        </Field>
      </div>
      <div className="field">
        <span className="field-label" aria-hidden />
        <div className="field-control min-w-0">
          <Checkbox name="isPublic" label="Show to requesters in the self-service portal once published" defaultChecked={values.isPublic} />
        </div>
      </div>
      {groups.length ? (
        <div className="field">
          <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Share with technician groups</span>
          <fieldset className="field-control min-w-0">
            <legend className="sr-only">Share with technician groups</legend>
            <p className="text-xs text-slate-500">Leave all unticked to share with every technician. The author and approvers always see it.</p>
            <div className="mt-1 grid gap-1 sm:grid-cols-3">
              {groups.map((g) => (
                <label key={g.value} className="flex items-center gap-2 text-[0.8667rem]">
                  <input type="checkbox" name="sharedGroupIds" value={g.value} defaultChecked={values.sharedGroupIds?.includes(g.value)} />
                  {g.label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      ) : null}
      {userGroups.length ? (
        <div className="field">
          <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Limit to user groups</span>
          <fieldset className="field-control min-w-0">
            <legend className="sr-only">Limit to user groups</legend>
            <p className="text-xs text-slate-500">In the portal, only requesters in these groups see the article. Leave all unticked for every requester.</p>
            <div className="mt-1 grid gap-1 sm:grid-cols-3">
              {userGroups.map((g) => (
                <label key={g.value} className="flex items-center gap-2 text-[0.8667rem]">
                  <input type="checkbox" name="userGroupIds" value={g.value} defaultChecked={values.userGroupIds?.includes(g.value)} />
                  {g.label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      ) : null}
      {existingFiles ? (
        // Phase 317: the Edit form's Attachments: the solution's files, each with Remove, and new ones.
        <div className="field">
          <span className="field-label" aria-hidden />
          <FormAttachments existing={existingFiles} className="field-control min-w-0" />
        </div>
      ) : showFiles ? (
        <Field label="Attachments" name="files">
          <FileDrop id="files" />
          <FieldError name="files" />
        </Field>
      ) : null}
      {additional}
      <FormMessages />
      {/* Save draft comes first so that pressing Enter in a field never publishes. A published
          article has no draft state, so its one action becomes the primary button. */}
      <FormFooter>
        {published ? null : <SubmitButton label="Save draft" />}
        <Button type="submit" name="intent" value="submit" variant={published ? "primary" : "secondary"}>
          {submitLabel}
        </Button>
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
      </FormFooter>
    </ActionForm>
  );
}
