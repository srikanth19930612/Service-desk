import type { ReactNode } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input, Select, Textarea } from "@/components/ui";
import { SURVEY_LANGUAGES, SURVEY_MESSAGES, type SurveyQuestionText, type SurveyTexts, type TranslationTexts } from "@/lib/survey-translation";
import { saveSurveyTranslationAction } from "./actions";

/** One row: what is translated, the box for the translation, and the default text beside it. */
function Row({ label, original, children }: { label: string; original: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)] sm:items-start">
      <div className="pt-1.5 text-[0.8667rem] text-sd-muted">{label}</div>
      <div>{children}</div>
      <div className="pt-1.5 text-xs text-slate-500">&ldquo;{original}&rdquo;</div>
    </div>
  );
}

const section = "text-[1.0667rem] font-semibold text-sd-title";

/**
 * The translation form: a box for each active question, each satisfaction level and each page
 * text, with the default text beside it. A blank box shows the default text. `used`: languages
 * that have a translation already (a new one picks among the others).
 */
export function TranslationForm({
  id,
  survey,
  translation,
  used,
}: {
  id: string | null;
  survey: { questions: SurveyQuestionText[]; levels: string[]; texts: SurveyTexts };
  translation: TranslationTexts | null;
  used: string[];
}) {
  return (
    <ActionForm action={saveSurveyTranslationAction.bind(null, id)} submitLabel="Save" className="max-w-5xl space-y-4">
      {id ? null : (
        <Card className="p-4">
          <Field label="Survey language" name="language">
            <Select
              name="language"
              placeholder="Select language"
              options={SURVEY_LANGUAGES.filter(([code]) => !used.includes(code)).map(([value, label]) => ({ value, label }))}
              className="max-w-xs"
            />
            <FieldError name="language" />
          </Field>
        </Card>
      )}
      <Card className="divide-y divide-sd-border p-4">
        <h2 className={section}>Survey questions</h2>
        {survey.questions.length ? (
          survey.questions.map((q, i) => (
            <Row key={q.id} label={`Question ${i + 1}`} original={q.text}>
              <Input name={`q_${q.id}`} defaultValue={translation?.questions[q.id] ?? ""} maxLength={500} aria-label={`Translation of question ${i + 1}`} />
            </Row>
          ))
        ) : (
          <p className="py-2 text-[0.8667rem] text-sd-muted">No active survey questions.</p>
        )}
      </Card>
      <Card className="divide-y divide-sd-border p-4">
        <h2 className={section}>Satisfaction levels</h2>
        {survey.levels.map((name, i) => (
          <Row key={name} label={`Level ${i + 1}`} original={name}>
            <Input name={`level_${name}`} defaultValue={translation?.levels[name] ?? ""} maxLength={60} aria-label={`Translation of level ${i + 1}`} />
          </Row>
        ))}
      </Card>
      <Card className="divide-y divide-sd-border p-4">
        <h2 className={section}>Messages</h2>
        {SURVEY_MESSAGES.map(([key, label]) => (
          <Row key={key} label={label} original={survey.texts[key]}>
            {key === "intro" || key === "thanks" ? (
              <Textarea name={`msg_${key}`} rows={2} defaultValue={translation?.messages[key] ?? ""} maxLength={1000} aria-label={`Translation of the message ${label}`} />
            ) : (
              <Input name={`msg_${key}`} defaultValue={translation?.messages[key] ?? ""} maxLength={1000} aria-label={`Translation of the message ${label}`} />
            )}
          </Row>
        ))}
      </Card>
    </ActionForm>
  );
}
