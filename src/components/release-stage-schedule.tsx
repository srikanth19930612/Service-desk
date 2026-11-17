// Phase 202: a release stage's own schedule on its card (the Stage notes tab), as the reference
// shows it on each stage from Development to Review: Scheduled start and end, Actual start and end.
// People who may edit the stage set them; others read them ("Not configured" until set).
// Phase 205: a change's UAT and Release stages use it too (the Release stage with its actual dates
// only), and the Review stage's Next review on (NextReview) sits beside it on both.
import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import type { FormState } from "@/lib/form";
import { toLocalInput } from "@/lib/local-time";
import { SCHEDULE_FIELDS, type StageSchedule } from "@/lib/releases/stage-schedule";
import { formatDateTime } from "@/lib/time";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function StageScheduleBlock({
  stage,
  label,
  schedule,
  canEdit,
  action,
  fields = SCHEDULE_FIELDS,
}: {
  stage: string;
  label: string;
  schedule: StageSchedule;
  canEdit: boolean;
  action: Action;
  /** The dates the stage has (a change's Release stage has the actual ones only). */
  fields?: readonly { key: keyof StageSchedule; label: string }[];
}) {
  return (
    <section aria-label={`${label} schedule`} data-schedule={stage} className="mb-3 rounded-md border border-sd-border p-3">
      <h4 className="mb-2 text-[0.8rem] font-semibold uppercase tracking-wide text-sd-muted">Schedule</h4>
      {canEdit ? (
        <ActionForm action={action} submitLabel="Save schedule" className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => (
              <Field key={f.key} label={f.label} name={f.key} id={`${stage}-${f.key}`}>
                <Input id={`${stage}-${f.key}`} name={f.key} type="datetime-local" defaultValue={toLocalInput(schedule[f.key])} />
                <FieldError name={f.key} />
              </Field>
            ))}
          </div>
        </ActionForm>
      ) : (
        <dl className="grid gap-x-4 gap-y-1 text-[0.8667rem] sm:grid-cols-2">
          {fields.map((f) => (
            <div key={f.key} className="flex gap-2">
              <dt className="text-sd-muted">{f.label}</dt>
              <dd className="text-sd-text">{schedule[f.key] ? formatDateTime(schedule[f.key]) : "Not configured"}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** Phase 205: the Review stage's Next review on, as the reference shows it above the stage's details. */
export function NextReview({ value, canEdit, action }: { value: Date | null; canEdit: boolean; action: Action }) {
  return (
    <section aria-label="Next review on" data-next-review className="mb-3 rounded-md border border-sd-border p-3">
      {canEdit ? (
        <ActionForm action={action} submitLabel="Save" className="flex flex-wrap items-end gap-3">
          <Field label="Next review on" name="nextReviewAt" id="next-review-at">
            <Input id="next-review-at" name="nextReviewAt" type="datetime-local" defaultValue={toLocalInput(value)} />
            <FieldError name="nextReviewAt" />
          </Field>
        </ActionForm>
      ) : (
        <p className="text-[0.8667rem]">
          <span className="text-sd-muted">Next review on</span> <span className="text-sd-text">{value ? formatDateTime(value) : "Not configured"}</span>
        </p>
      )}
    </section>
  );
}
