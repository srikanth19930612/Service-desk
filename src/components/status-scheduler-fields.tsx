// The parts of the reference's status dialog the request forms share: the First Call Resolution
// box when a request is closed, and the Status Scheduler (a later status change, To a status On
// a date and time). Server-rendered fields for an ActionForm; FieldError reads its errors.
import { FieldError } from "@/components/action-form";

const control = "mt-1 h-[1.8667rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem]";

/** First Call Resolution, ticked at first when the request was neither reopened nor reassigned. */
export function FcrBox({ suggested, id = "fcr", hint }: { suggested: boolean; id?: string; hint?: string }) {
  return (
    <div>
      <input type="hidden" name="fcrAsked" value="1" />
      <label htmlFor={id} className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
        <input id={id} type="checkbox" name="firstCallResolved" defaultChecked={suggested} />
        First Call Resolution (FCR)
      </label>
      {hint ? <p className="ml-6 text-[0.7333rem] text-sd-muted">{hint}</p> : null}
    </div>
  );
}

/** "Schedule status change": To a status, On a date and time (the person's own time zone). */
export function StatusSchedulerFields({ statuses, idPrefix = "schedule" }: { statuses: { value: string; label: string }[]; idPrefix?: string }) {
  return (
    <fieldset className="space-y-1.5 rounded border border-sd-border p-2">
      <legend className="px-1 text-[0.8rem] text-sd-muted">Status Scheduler</legend>
      <label htmlFor={`${idPrefix}-on`} className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
        <input id={`${idPrefix}-on`} type="checkbox" name="scheduleOn" />
        Schedule status change
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label htmlFor={`${idPrefix}-to`} className="block text-[0.8rem] text-sd-muted">
          To
          <select id={`${idPrefix}-to`} name="scheduleStatusId" defaultValue="" className={control}>
            <option value="">-- Select To --</option>
            {statuses.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <FieldError name="scheduleStatusId" />
        </label>
        <label htmlFor={`${idPrefix}-at`} className="block text-[0.8rem] text-sd-muted">
          On
          <input id={`${idPrefix}-at`} type="datetime-local" name="scheduleAt" className={control} />
          <FieldError name="scheduleAt" />
        </label>
      </div>
      <p className="text-[0.7333rem] text-sd-muted">The status changes to the one chosen at that time.</p>
    </fieldset>
  );
}

/** Whether a request would count as resolved on first call now: never reopened or reassigned. */
export const suggestedFcr = (r: { reopenCount: number; technicianReassignCount: number; groupReassignCount: number }) =>
  r.reopenCount === 0 && r.technicianReassignCount === 0 && r.groupReassignCount === 0;
