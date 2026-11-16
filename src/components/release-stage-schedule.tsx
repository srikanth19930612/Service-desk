// Phase 202: a release stage's own schedule on its card (the Stage notes tab), as the reference
// shows it on each stage from Development to Review: Scheduled start and end, Actual start and end.
// People who may edit the stage set them; others read them ("Not configured" until set).
import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import { saveReleaseStageScheduleAction } from "@/app/(console)/releases/actions";
import { toLocalInput } from "@/lib/local-time";
import { SCHEDULE_FIELDS, type StageSchedule } from "@/lib/releases/stage-schedule";
import { formatDateTime } from "@/lib/time";

export function ReleaseStageSchedule({ releaseId, stage, label, schedule, canEdit }: { releaseId: string; stage: string; label: string; schedule: StageSchedule; canEdit: boolean }) {
  return (
    <section aria-label={`${label} schedule`} data-schedule={stage} className="mb-3 rounded-md border border-sd-border p-3">
      <h4 className="mb-2 text-[0.8rem] font-semibold uppercase tracking-wide text-sd-muted">Schedule</h4>
      {canEdit ? (
        <ActionForm action={saveReleaseStageScheduleAction.bind(null, releaseId, stage)} submitLabel="Save schedule" className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2">
            {SCHEDULE_FIELDS.map((f) => (
              <Field key={f.key} label={f.label} name={f.key} id={`${stage}-${f.key}`}>
                <Input id={`${stage}-${f.key}`} name={f.key} type="datetime-local" defaultValue={toLocalInput(schedule[f.key])} />
                <FieldError name={f.key} />
              </Field>
            ))}
          </div>
        </ActionForm>
      ) : (
        <dl className="grid gap-x-4 gap-y-1 text-[0.8667rem] sm:grid-cols-2">
          {SCHEDULE_FIELDS.map((f) => (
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
