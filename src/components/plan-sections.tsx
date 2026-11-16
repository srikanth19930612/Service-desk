// Phase 201: a change's or release's Planning, as the reference has it: Impact details, Rollout
// plan, Backout plan and Checklist, each saying who last changed it and when. One Save for all four.
import { ActionForm } from "@/components/action-form";
import { Field, Textarea } from "@/components/ui";
import type { FormState } from "@/lib/form";
import { PLAN_SECTIONS, planUpdates, type PlanField } from "@/lib/plan-updates";
import { formatDateTime } from "@/lib/time";

const HINTS: Record<"change" | "release", Record<PlanField, string>> = {
  change: {
    impactDetails: "Who and what is affected, and for how long.",
    rolloutPlan: "The steps to make the change.",
    backoutPlan: "How to undo it if something goes wrong.",
    checklist: "Checks before, during and after.",
  },
  release: {
    impactDetails: "Who and what the release affects, and for how long.",
    rolloutPlan: "How the release goes live.",
    backoutPlan: "How to undo it.",
    checklist: "Checks before, during and after.",
  },
};

export async function PlanSections({
  kind,
  id,
  values,
  canEdit,
  action,
}: {
  kind: "change" | "release";
  id: string;
  values: Record<PlanField, string | null>;
  canEdit: boolean;
  action: (state: FormState, formData: FormData) => Promise<FormState>;
}) {
  const updates = await planUpdates(kind, id);
  return (
    <ActionForm action={action} hideSubmit={!canEdit} className="space-y-4">
      {PLAN_SECTIONS.map((s) => {
        const u = updates[s.key];
        return (
          // Phase 204: an anchor each, for a change's Actions > Enter impact details and the others.
          <section key={s.key} id={`plan-${s.key}`} aria-label={s.label} data-plan={s.key} className="scroll-mt-16">
            <Field label={s.label} name={s.key} hint={HINTS[kind][s.key]}>
              <Textarea name={s.key} rows={5} defaultValue={values[s.key] ?? ""} disabled={!canEdit} />
            </Field>
            {u ? (
              <p className="mt-1 text-[0.8rem] text-sd-muted">
                Updated by {u.by} on {formatDateTime(u.at)}
              </p>
            ) : null}
          </section>
        );
      })}
    </ActionForm>
  );
}
