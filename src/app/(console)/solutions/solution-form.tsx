import { ActionForm, FieldError, SubmitButton } from "@/components/action-form";
import { Button, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import type { TopicNode } from "@/lib/solutions/topics";

type Values = {
  title?: string;
  content?: string;
  keywords?: string[];
  topicId?: string | null;
  isPublic?: boolean;
  reviewAt?: Date | null;
  expiresAt?: Date | null;
  sharedGroupIds?: string[];
};

const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export function SolutionForm({
  action,
  topics,
  values,
  showFiles,
  submitLabel,
  published = false,
  additional,
  groups = [],
}: {
  /** Technician groups the article can be shared with. */
  groups?: { value: string; label: string }[];
  /** Additional fields (RecordFieldInputs), shown before the buttons. */
  additional?: React.ReactNode;
  action: Parameters<typeof ActionForm>[0]["action"];
  topics: TopicNode[];
  values: Values;
  showFiles: boolean;
  submitLabel: string;
  published?: boolean;
}) {
  return (
    <ActionForm action={action} hideSubmit className="max-w-4xl space-y-5">
      <Field label="Title" name="title">
        <Input name="title" defaultValue={values.title} maxLength={250} />
        <FieldError name="title" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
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
      <Field label="Solution" name="content" hint="Plain text. Use numbered lines for steps.">
        <Textarea name="content" rows={16} defaultValue={values.content} className="font-mono text-sm" />
        <FieldError name="content" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Review by" name="reviewAt" hint="Leave empty for the default review period.">
          <Input name="reviewAt" type="date" defaultValue={day(values.reviewAt)} />
          <FieldError name="reviewAt" />
        </Field>
        <Field label="Expires on (optional)" name="expiresAt" hint="Expired articles are hidden from search.">
          <Input name="expiresAt" type="date" defaultValue={day(values.expiresAt)} />
          <FieldError name="expiresAt" />
        </Field>
      </div>
      <Checkbox name="isPublic" label="Show to requesters in the self-service portal once published" defaultChecked={values.isPublic} />
      {groups.length ? (
        <fieldset className="min-w-0">
          <legend className="text-sm font-medium text-slate-700">Share with technician groups</legend>
          <p className="text-xs text-slate-500">Leave all unticked to share with every technician. The author and approvers always see it.</p>
          <div className="mt-1 grid gap-1 sm:grid-cols-3">
            {groups.map((g) => (
              <label key={g.value} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="sharedGroupIds" value={g.value} defaultChecked={values.sharedGroupIds?.includes(g.value)} />
                {g.label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {showFiles ? (
        <Field label="Attachments" name="files">
          <input id="files" name="files" type="file" multiple className="mt-1 block text-sm" />
          <FieldError name="files" />
        </Field>
      ) : null}
      {additional}
      {/* Save draft comes first so that pressing Enter in a field never publishes. A published
          article has no draft state, so it gets the one button. */}
      <div className="flex flex-wrap gap-2">
        {published ? null : <SubmitButton label="Save draft" />}
        <Button type="submit" name="intent" value="submit" variant="secondary">
          {submitLabel}
        </Button>
      </div>
    </ActionForm>
  );
}
