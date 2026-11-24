"use client";

import { useState } from "react";
import { FORM_RULE_ACTIONS, type FormRuleAction, type FormRuleActionType } from "@/lib/requests/form-rules";

type Option = { value: string; label: string };
/** A field rules can act on; `choices` lists the values "fill in" can use (none: free text). */
export type RuleTarget = { key: string; label: string; choices?: Option[] };

/**
 * Edits form rule actions and posts them as JSON in a hidden input named `name`. A new rule starts
 * with one "Show" action; `startEmpty` (Phase 294: the stored actions did not read) starts with none,
 * so a save cannot put that action in their place.
 */
export function FormRuleActionsEditor({ name, initial, targets, startEmpty = false }: { name: string; initial: FormRuleAction[]; targets: RuleTarget[]; startEmpty?: boolean }) {
  const [actions, setActions] = useState<FormRuleAction[]>(initial.length || startEmpty ? initial : [{ type: "show", field: targets[0]?.key ?? "description" }]);
  const update = (i: number, patch: Partial<FormRuleAction>) => setActions((as) => as.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const target = (key: string) => targets.find((t) => t.key === key);

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
      <input type="hidden" name={name} value={JSON.stringify(actions.map((a) => (a.type === "set" ? a : { type: a.type, field: a.field })))} />
      {actions.map((a, i) => {
        const t = target(a.field);
        return (
          <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <select
              aria-label={`Action ${i + 1}`}
              value={a.type}
              onChange={(e) => update(i, { type: e.target.value as FormRuleActionType })}
              className="rounded border border-slate-300 px-2 py-1"
            >
              {Object.entries(FORM_RULE_ACTIONS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <select aria-label={`Field for action ${i + 1}`} value={a.field} onChange={(e) => update(i, { field: e.target.value, value: "" })} className="rounded border border-slate-300 px-2 py-1">
              {targets.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
            {a.type === "set" ? (
              t?.choices ? (
                <select aria-label={`Value for action ${i + 1}`} value={a.value ?? ""} onChange={(e) => update(i, { value: e.target.value })} className="rounded border border-slate-300 px-2 py-1">
                  <option value="">— Choose —</option>
                  {t.choices.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input aria-label={`Value for action ${i + 1}`} value={a.value ?? ""} onChange={(e) => update(i, { value: e.target.value })} className="rounded border border-slate-300 px-2 py-1" maxLength={500} />
              )
            ) : null}
            <button type="button" onClick={() => setActions((as) => as.filter((_, j) => j !== i))} className="text-xs text-red-700 hover:underline" aria-label={`Remove action ${i + 1}`}>
              Remove
            </button>
          </div>
        );
      })}
      <button type="button" onClick={() => setActions((as) => [...as, { type: "show", field: targets[0]?.key ?? "description" }])} className="text-sm text-indigo-700 hover:underline">
        + Add action
      </button>
    </div>
  );
}
