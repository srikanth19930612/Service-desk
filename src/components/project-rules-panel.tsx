// The reference's project Settings: the schedule and closure rules, each an on/off switch that
// saves at once. Used by a project's Settings tab and (Phase 186) a project template's Settings.
import { RuleSwitch } from "@/components/rule-switch";
import type { FormState } from "@/lib/form";
import { EXCLUSIVE, PROJECT_RULES, ruleLabel, type ProjectRules, type RuleKey } from "@/lib/projects/rules";

export function ProjectRulesPanel({
  rules,
  canEdit,
  actionFor,
  headingLevel = 2,
}: {
  rules: ProjectRules;
  canEdit: boolean;
  /** The server action that sets one rule (already bound to the project or template). */
  actionFor: (key: RuleKey, on: boolean) => () => Promise<FormState>;
  headingLevel?: 2 | 3;
}) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="max-w-4xl space-y-6">
      {(
        [
          ["schedule", "Schedule settings"],
          ["closure", "Closure settings"],
        ] as const
      ).map(([group, title]) => (
        <section key={group} aria-labelledby={`rules-${group}`} className="space-y-1">
          <H id={`rules-${group}`} className="font-semibold">
            {title}
          </H>
          <ul className="divide-y divide-slate-100">
            {PROJECT_RULES.filter((r) => r.group === group).map((r) => {
              const other = EXCLUSIVE[r.key];
              return (
                <li key={r.key} className="flex items-start justify-between gap-6 py-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-slate-800">{r.label}</p>
                    <p className="text-sm text-slate-500">{r.help}</p>
                    {"limits" in r ? (
                      <details className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900">
                        <summary className="cursor-pointer">Read the limitations before turning it on.</summary>
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">
                          {r.limits.map((l) => (
                            <li key={l}>{l}</li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                  <RuleSwitch
                    action={actionFor(r.key, !rules[r.key])}
                    on={rules[r.key]}
                    label={r.label}
                    disabled={!canEdit}
                    confirm={!rules[r.key] && other && rules[other] ? `Turning this on turns off "${ruleLabel(other)}". Go on?` : undefined}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
