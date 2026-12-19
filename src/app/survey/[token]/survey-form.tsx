"use client";

import { useActionState } from "react";
import { useFieldErrorFocus } from "@/components/form-errors";
import { Button, FormError } from "@/components/ui";
import type { FormState } from "@/lib/form";
import type { SurveyTexts } from "@/lib/survey-translation";

/**
 * The survey's questions. `action`: what saves the answers, already tied to the survey by its
 * page (the emailed link's token, or the signed-in requester's own survey; Phase 352).
 * `levels`: the satisfaction levels a rating offers, worst first, as
 * shown (translated); a rating is posted as the level's number. `lang`: the translation shown
 * (empty for the default texts), so the reply comes back in it. `preview`: shown to the desk in
 * Setup, read-only, with nothing to send. `closed`: the survey can no longer be answered, and
 * this says why in place of the questions. The signed-in page passes it once its survey is
 * answered and keeps the form in place, so the thanks stay up when saving refreshes the page.
 */
export function SurveyForm({
  action: save,
  lang,
  texts,
  questions,
  levels,
  preview = false,
  closed,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  lang: string;
  texts: SurveyTexts;
  questions: { id: string; text: string; type: string }[];
  levels: string[];
  preview?: boolean;
  closed?: string;
}) {
  const [state, action, pending] = useActionState(save, undefined);
  const form = useFieldErrorFocus(state);
  if (state?.ok) {
    return (
      <p role="status" className="mt-6 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
        {texts.thanks}
      </p>
    );
  }
  if (closed) return <p className="mt-4 text-sm text-slate-600">{closed}</p>;
  return (
    <form ref={form} action={preview ? undefined : action} className="mt-6">
      <input type="hidden" name="lang" value={lang} />
      <fieldset disabled={preview} className="space-y-6">
        {questions.map((q) => (
          <fieldset key={q.id}>
            <legend className="text-sm font-medium text-slate-800">{q.text}</legend>
            {q.type === "RATING" ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {levels.map((label, i) => (
                  <label key={i} className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-sm has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50">
                    <input type="radio" name={`q_${q.id}`} value={String(i + 1)} className="sr-only" />
                    {label}
                  </label>
                ))}
              </div>
            ) : q.type === "YES_NO" ? (
              <div className="mt-2 flex gap-4 text-sm">
                <label className="flex items-center gap-1.5">
                  <input type="radio" name={`q_${q.id}`} value="yes" /> {texts.yes}
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" name={`q_${q.id}`} value="no" /> {texts.no}
                </label>
              </div>
            ) : (
              <textarea name={`q_${q.id}`} rows={3} aria-label={q.text} className="mt-2 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            )}
            {state?.fieldErrors?.[`q_${q.id}`] ? <p data-field-error={`q_${q.id}`} className="mt-1 text-xs text-red-600">{state.fieldErrors[`q_${q.id}`]![0]}</p> : null}
          </fieldset>
        ))}
        <label className="block text-sm">
          <span className="font-medium text-slate-800">{texts.comment}</span>
          <textarea name="comment" rows={3} className="mt-2 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <FormError message={state?.error} />
        {/* Phase 256: the reference's Thanks Message, just above the Send button. */}
        {texts.beforeSend ? <p className="whitespace-pre-line text-sm text-slate-700">{texts.beforeSend}</p> : null}
        <Button type="submit" disabled={pending || preview}>
          {texts.send}
        </Button>
      </fieldset>
    </form>
  );
}
