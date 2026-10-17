"use client";

import { useActionState } from "react";
import { Button, FormError } from "@/components/ui";
import { submitSurvey } from "./actions";

const RATINGS = [
  ["1", "Very poor"],
  ["2", "Poor"],
  ["3", "OK"],
  ["4", "Good"],
  ["5", "Excellent"],
] as const;

export function SurveyForm({ token, thanks, questions }: { token: string; thanks: string; questions: { id: string; text: string; type: string }[] }) {
  const [state, action, pending] = useActionState(submitSurvey.bind(null, token), undefined);
  if (state?.ok) {
    return (
      <p role="status" className="mt-6 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
        {thanks}
      </p>
    );
  }
  return (
    <form action={action} className="mt-6 space-y-6">
      {questions.map((q) => (
        <fieldset key={q.id}>
          <legend className="text-sm font-medium text-slate-800">{q.text}</legend>
          {q.type === "RATING" ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {RATINGS.map(([value, label]) => (
                <label key={value} className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-sm has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50">
                  <input type="radio" name={`q_${q.id}`} value={value} className="sr-only" />
                  {value} · {label}
                </label>
              ))}
            </div>
          ) : q.type === "YES_NO" ? (
            <div className="mt-2 flex gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <input type="radio" name={`q_${q.id}`} value="yes" /> Yes
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" name={`q_${q.id}`} value="no" /> No
              </label>
            </div>
          ) : (
            <textarea name={`q_${q.id}`} rows={3} aria-label={q.text} className="mt-2 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          )}
          {state?.fieldErrors?.[`q_${q.id}`] ? <p className="mt-1 text-xs text-red-600">{state.fieldErrors[`q_${q.id}`]![0]}</p> : null}
        </fieldset>
      ))}
      <label className="block text-sm">
        <span className="font-medium text-slate-800">Anything else you want to tell us?</span>
        <textarea name="comment" rows={3} className="mt-2 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
      </label>
      <FormError message={state?.error} />
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send feedback"}
      </Button>
    </form>
  );
}
