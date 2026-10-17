import { FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { Question } from "@/lib/requests/catalog";

/** Renders template questions as form fields named q_<id>. */
export function QuestionFields({ questions }: { questions: Question[] }) {
  if (questions.length === 0) return null;
  return (
    <fieldset className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      <legend className="px-1 text-sm font-medium">Details we need</legend>
      {questions.map((q) => {
        const name = `q_${q.id}`;
        const label = `${q.label}${q.required ? " *" : ""}`;
        const control =
          q.type === "PARAGRAPH" ? (
            <Textarea name={name} rows={4} />
          ) : q.type === "NUMBER" ? (
            <Input name={name} type="number" step="any" />
          ) : q.type === "DATE" ? (
            <Input name={name} type="date" />
          ) : q.type === "YES_NO" ? (
            <Select
              name={name}
              placeholder="— Select —"
              options={[
                { value: "yes", label: "Yes" },
                { value: "no", label: "No" },
              ]}
            />
          ) : q.type === "SELECT" ? (
            <Select name={name} placeholder="— Select —" options={(q.options ?? []).map((o) => ({ value: o, label: o }))} />
          ) : q.type === "MULTI" ? (
            <div className="mt-1 space-y-1">
              {(q.options ?? []).map((o) => (
                <label key={o} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name={name} value={o} className="h-4 w-4 rounded border-slate-300" /> {o}
                </label>
              ))}
            </div>
          ) : (
            <Input name={name} />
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
