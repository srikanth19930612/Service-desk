"use client";
// Phase 237: the request's own clock in its Actions menu, as the reference's Stop Timer and Start
// Timer. A successful save changes the status, so the page swaps Stop timer for Start timer (and
// back) and the control that was used unmounts with its message. The confirmation is kept here,
// one level up, where it survives the swap.
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { ActionForm, ConfirmButton } from "@/components/action-form";
import { StatusSchedulerFields } from "@/components/status-scheduler-fields";
import { Field, menuItem, Textarea } from "@/components/ui";
import type { FormState } from "@/lib/form";
import type { TimerAction } from "@/lib/requests/request-timer";

export function RequestTimerControl({
  timer,
  stop,
  start,
  statuses,
}: {
  timer: TimerAction;
  stop: (state: FormState, formData: FormData) => Promise<FormState>;
  start: () => Promise<FormState>;
  /** The statuses a scheduled change may go to (Stop timer's Schedule status change). */
  statuses: { value: string; label: string }[];
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [stopOpen, setStopOpen] = useState(false);
  // The success message is shown once, below; the control itself keeps only its errors.
  const remember = (result: FormState): FormState => {
    setNotice(result?.ok && result.message ? result.message : null);
    return result?.ok ? { ...result, message: undefined } : result;
  };
  return (
    <>
      {timer === "start" ? (
        <ConfirmButton action={async () => remember(await start())} label="Start timer" variant="menu" />
      ) : (
        // MenuDisclosure's markup, but the form exists only while open: closed, it would leave its
        // Comments and scheduler labels hidden on every request page.
        <details data-item="stop-timer" onToggle={(e) => setStopOpen(e.currentTarget.open)}>
          <summary className={menuItem}>
            Stop timer
            <ChevronRight className="ml-auto h-3.5 w-3.5 text-slate-400 [details[open]>summary>&]:rotate-90" aria-hidden />
          </summary>
          {stopOpen ? (
            <div className="my-1 w-[20rem] max-w-full rounded-md border border-sd-border bg-sd-panel px-3 py-3">
              <ActionForm action={async (state, formData) => remember(await stop(state, formData))} submitLabel="Save" className="space-y-2">
                <p className="text-xs text-slate-500">The request goes On Hold and its due times wait until the timer starts again.</p>
                <Field label="Comments" name="comments" id="stop-timer-comments">
                  <Textarea id="stop-timer-comments" name="comments" rows={2} maxLength={500} />
                </Field>
                <StatusSchedulerFields statuses={statuses} idPrefix="stop-timer-schedule" />
              </ActionForm>
            </div>
          ) : null}
        </details>
      )}
      {notice ? (
        <p role="status" data-timer-notice className="px-3 pb-1 text-xs text-green-700">
          {notice}
        </p>
      ) : null}
    </>
  );
}
