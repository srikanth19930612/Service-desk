"use client";

import { useState } from "react";
import { removedOptions } from "@/components/custom-action-editor";
import { SETTABLE_SOURCE } from "@/lib/automation/action-chosen";
import { withParentNames } from "@/lib/requests/category-choices";
import { SETTABLE_FIELDS, type RuleAction, type SettableField } from "@/lib/requests/rules";

type Option = { value: string; label: string };


/** Edits a business rule's action list; posts JSON in a hidden input named `name`. */
export function RuleActionsEditor({ name, initial, options }: { name: string; initial: RuleAction[]; options: Record<string, Option[]> }) {
  const [actions, setActions] = useState<RuleAction[]>(initial);
  // Phase 490: these lists stand alone, so a sub category or item name used under several parents says which one it is.
  const valuesOf = (f: SettableField) => {
    const source: string = SETTABLE_SOURCE[f];
    return source === "subCategory" || source === "item" ? withParentNames(options, source) : (options[source] ?? []);
  };
  const update = (i: number, a: RuleAction) => setActions((xs) => xs.map((x, j) => (j === i ? a : x)));

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <input type="hidden" name={name} value={JSON.stringify(actions)} />
      {actions.length === 0 ? <p className="text-sm text-slate-500">No actions yet.</p> : null}
      {actions.map((a, i) => (
        <div key={i} className="flex flex-wrap items-start gap-2 border-b border-slate-100 pb-3 text-sm last:border-0">
          {a.type === "set" ? (
            <>
              <span className="py-1">Set</span>
              <select
                value={a.field}
                aria-label="Field to set"
                onChange={(e) => update(i, { type: "set", field: e.target.value as SettableField, value: "" })}
                className="rounded border border-slate-300 px-2 py-1"
              >
                {(Object.keys(SETTABLE_FIELDS) as SettableField[]).map((f) => (
                  <option key={f} value={f}>
                    {SETTABLE_FIELDS[f]}
                  </option>
                ))}
              </select>
              <span className="py-1">to</span>
              <select value={a.value} aria-label="Value" onChange={(e) => update(i, { ...a, value: e.target.value })} className="min-w-48 rounded border border-slate-300 px-2 py-1">
                <option value="">— choose —</option>
                {valuesOf(a.field).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
                {/* Phase 293: a value set before and no longer offered (removed) stays shown and chosen. */}
                {removedOptions([a.value], valuesOf(a.field))}
              </select>
            </>
          ) : a.type === "custom" ? (
            <label className="grid w-full max-w-2xl gap-1">
              <span className="text-slate-600">Run custom actions (after the change is saved; click each one you want)</span>
              <select
                multiple
                value={a.actionIds}
                aria-label="Custom actions to run"
                onChange={(e) => update(i, { type: "custom", actionIds: [...e.target.selectedOptions].map((o) => o.value) })}
                className="min-h-20 rounded border border-slate-300 px-2 py-1"
              >
                {(options.customAction ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
                {removedOptions(a.actionIds, options.customAction ?? [])}
              </select>
            </label>
          ) : a.type === "abort" ? (
            <label className="grid w-full max-w-2xl gap-1">
              <span className="text-slate-600">Abort: refuse the create, edit or delete with this message (later rules do not run)</span>
              <input value={a.message} aria-label="Abort message" onChange={(e) => update(i, { type: "abort", message: e.target.value })} className="rounded border border-slate-300 px-2 py-1" />
            </label>
          ) : (
            <div className="grid w-full max-w-2xl gap-2">
              <label>
                <span className="text-slate-600">Send email to (comma separated: requester, technician, group, role:Role name, or email addresses)</span>
                <input
                  value={a.to.join(", ")}
                  onChange={(e) => update(i, { ...a, to: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
                  className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
                />
              </label>
              <label>
                <span className="text-slate-600">Subject</span>
                <input value={a.subject} onChange={(e) => update(i, { ...a, subject: e.target.value })} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" />
              </label>
              <label>
                <span className="text-slate-600">Message (placeholders such as {"{{request.ref}}"} work here)</span>
                <textarea value={a.body} rows={4} onChange={(e) => update(i, { ...a, body: e.target.value })} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" />
              </label>
            </div>
          )}
          <button type="button" onClick={() => setActions((xs) => xs.filter((_, j) => j !== i))} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label="Remove action">
            ✕
          </button>
        </div>
      ))}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setActions((xs) => [...xs, { type: "set", field: "groupId", value: "" }])}
          className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50"
        >
          + Set a field
        </button>
        <button
          type="button"
          onClick={() => setActions((xs) => [...xs, { type: "notify", to: ["technician"], subject: "[{{request.ref}}] {{request.subject}}", body: "{{request.link}}" }])}
          className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50"
        >
          + Send an email
        </button>
        <button type="button" onClick={() => setActions((xs) => [...xs, { type: "custom", actionIds: [] }])} className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50">
          + Run custom actions
        </button>
        <button
          type="button"
          onClick={() => setActions((xs) => [...xs, { type: "abort", message: "This request cannot be changed this way." }])}
          className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50"
        >
          + Abort
        </button>
      </div>
    </div>
  );
}
