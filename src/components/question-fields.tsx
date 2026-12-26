"use client";

import { useRef, useState } from "react";
import { FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { askedQuestions, pickedChoices, type Question } from "@/lib/requests/catalog";

/** Up to this many choices are explained together before one is picked; a longer list says it once picked. */
const EXPLAINED = 5;

/** What the picked choice means, or before that, what each of a few choices means. */
function ChoiceHelp({ question, picked }: { question: Question; picked: string }) {
  const help = question.optionHelp ?? {};
  if (picked) return help[picked] ? <p data-choice-help className="mt-1 text-[0.8rem] text-sd-muted">{help[picked]}</p> : null;
  const said = (question.options ?? []).filter((o) => help[o]);
  if (!said.length || (question.options ?? []).length > EXPLAINED) return null;
  return (
    <ul data-choice-help className="mt-1 space-y-0.5 text-[0.8rem] text-sd-muted">
      {said.map((o) => (
        <li key={o}>
          <span className="font-medium text-sd-text">{o}:</span> {help[o]}
        </li>
      ))}
    </ul>
  );
}

/**
 * The template's questions as form fields named q_<id>; `values` (answers already given, by question
 * id) fill them in. Phase 452: each says what it is for, a picked choice says what it means, and a
 * question that waits on another answer appears once that is given.
 */
export function QuestionFields({ questions, values = {} }: { questions: Question[]; values?: Record<string, string> }) {
  const box = useRef<HTMLFieldSetElement>(null);
  const [live, setLive] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, values[q.id] ? (q.type === "MULTI" ? pickedChoices(q, values[q.id]) : [values[q.id]]) : []])),
  );
  if (questions.length === 0) return null;
  const asked = askedQuestions(questions, (q) => live[q.id] ?? []);
  // What was typed in a question that goes and comes back is kept for the visit.
  const read = () => {
    const fields = box.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[name^='q_']") ?? [];
    const now: Record<string, string[]> = {};
    for (const f of fields) {
      const id = f.name.slice(2);
      now[id] ??= [];
      const off = f instanceof HTMLInputElement && f.type === "checkbox" && !f.checked;
      const q = questions.find((x) => x.id === id);
      if (!off && f.value) now[id].push(q?.type === "YES_NO" ? (f.value === "yes" ? "Yes" : "No") : f.value);
    }
    setLive((was) => ({ ...was, ...now }));
  };
  return (
    <fieldset ref={box} onChange={read} className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      <legend className="px-1 text-sm font-medium">Details we need</legend>
      {asked.map((q) => {
        const name = `q_${q.id}`;
        const picked = live[q.id] ?? [];
        const value = q.type === "MULTI" ? picked.join(", ") : (picked[0] ?? "");
        const label = `${q.label}${q.required ? " *" : ""}`;
        const control =
          q.type === "PARAGRAPH" ? (
            <Textarea name={name} rows={4} defaultValue={value} />
          ) : q.type === "NUMBER" ? (
            <Input name={name} type="number" step="any" defaultValue={value} />
          ) : q.type === "DATE" ? (
            <Input name={name} type="date" defaultValue={value} />
          ) : q.type === "YES_NO" ? (
            <Select
              name={name}
              placeholder="— Select —"
              options={[
                { value: "yes", label: "Yes" },
                { value: "no", label: "No" },
              ]}
              defaultValue={value === "Yes" ? "yes" : value === "No" ? "no" : ""}
            />
          ) : q.type === "SELECT" ? (
            <>
              <Select name={name} placeholder="— Select —" options={(q.options ?? []).map((o) => ({ value: o, label: o }))} defaultValue={value} />
              <ChoiceHelp question={q} picked={value} />
            </>
          ) : q.type === "MULTI" ? (
            <div className="mt-1 space-y-1">
              {(q.options ?? []).map((o) => (
                <label key={o} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name={name} value={o} defaultChecked={picked.includes(o)} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
                  <span>
                    {o}
                    {q.optionHelp?.[o] ? <span className="block text-[0.8rem] text-sd-muted">{q.optionHelp[o]}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <Input name={name} defaultValue={value} />
          );
        return (
          <Field key={q.id} label={label} name={name} hint={q.help}>
            {control}
            <FieldError name={name} />
          </Field>
        );
      })}
    </fieldset>
  );
}

/** Read-only list of answers on a request. */
export function AnswerList({ answers }: { answers: unknown }) {
  const list = Array.isArray(answers) ? (answers as { id: string; label: string; value: string }[]) : [];
  if (list.length === 0) return null;
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {list.map((a) => (
        <div key={a.id}>
          <dt className="text-xs text-slate-500">{a.label}</dt>
          <dd className="text-sm whitespace-pre-wrap">{a.value}</dd>
        </div>
      ))}
    </dl>
  );
}
