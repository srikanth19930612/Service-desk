import { ArrowDown, ArrowUp } from "lucide-react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { MAX_LEVELS, MIN_LEVELS } from "@/lib/survey-levels";
import { addLevelAction, deleteLevelAction, moveLevelAction, renameLevelAction } from "./actions";

const iconButton = "rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30";

export default async function SurveyLevelsPage() {
  await requireAdmin("admin.portal");
  const { levels } = await getSetting("surveyLevels");
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Satisfaction levels"
        description="The answers a rating question offers, from bad at the top to good at the bottom. Moving a level up or down changes its place on the scale. Earlier answers keep the level they were given."
      />
      <ol aria-label="Satisfaction levels" className="divide-y divide-sd-border rounded border border-sd-border bg-white">
        {levels.map((name, i) => (
          <li key={`${i}-${name}`} data-level={name} className="flex flex-wrap items-start gap-3 px-3 py-2">
            <div className="w-28 pt-1.5 text-xs text-slate-500">Satisfaction level {i + 1}</div>
            <ActionForm action={renameLevelAction.bind(null, i)} submitLabel="Rename" className="flex flex-1 flex-wrap items-start gap-2">
              <Input name="name" defaultValue={name} maxLength={60} aria-label={`Name of level ${i + 1}`} className="w-56" />
              <FieldError name="name" />
            </ActionForm>
            <div className="flex items-center gap-1">
              <form action={moveLevelAction.bind(null, i, -1)}>
                <button className={iconButton} disabled={i === 0} aria-label={`Move ${name} up`} title="Move up">
                  <ArrowUp className="h-4 w-4" aria-hidden />
                </button>
              </form>
              <form action={moveLevelAction.bind(null, i, 1)}>
                <button className={iconButton} disabled={i === levels.length - 1} aria-label={`Move ${name} down`} title="Move down">
                  <ArrowDown className="h-4 w-4" aria-hidden />
                </button>
              </form>
              {levels.length > MIN_LEVELS ? (
                <ConfirmButton action={deleteLevelAction.bind(null, i)} label="Delete" variant="ghost" confirm={`Delete the level "${name}"? Earlier answers keep it.`} />
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {levels.length < MAX_LEVELS ? (
        <Card className="p-4">
          <ActionForm action={addLevelAction} submitLabel="Add level" className="flex flex-wrap items-end gap-3">
            <Field label="New level (added at the good end)" name="name" id="level-name">
              <Input id="level-name" name="name" maxLength={60} className="w-64" />
              <FieldError name="name" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
