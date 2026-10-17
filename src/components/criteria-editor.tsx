"use client";

import { useState } from "react";
import { CRITERIA_FIELDS, OPERATORS, REF_OPERATORS, TEXT_OPERATORS, type Condition, type Criteria, type CriteriaField, type Operator } from "@/lib/requests/criteria";

type Option = { value: string; label: string };
export type CriteriaOptions = Record<string, Option[]>;

const EDITABLE_FIELDS = (Object.keys(CRITERIA_FIELDS) as CriteriaField[]).filter((f) => {
  const meta = CRITERIA_FIELDS[f];
  return !("source" in meta && meta.source === "user");
});

const fieldMeta = (f: CriteriaField) => CRITERIA_FIELDS[f] as { label: string; type: string; source?: string; options?: readonly string[] };
const operatorsFor = (f: CriteriaField): Operator[] => (fieldMeta(f).type === "text" ? TEXT_OPERATORS : REF_OPERATORS);

/** Edits a criteria object and posts it as JSON in a hidden input named `name`. */
export function CriteriaEditor({ name, initial, options }: { name: string; initial: Criteria; options: CriteriaOptions }) {
  const [match, setMatch] = useState<Criteria["match"]>(initial.match);
  const [conditions, setConditions] = useState<Condition[]>(initial.conditions);

  const update = (i: number, patch: Partial<Condition>) =>
    setConditions((cs) => cs.map((c, j) => (j === i ? ({ ...c, ...patch } as Condition) : c)));

  const valueOptions = (f: CriteriaField): Option[] => {
    const meta = fieldMeta(f);
    if (meta.type === "enum") return (meta.options ?? []).map((o) => ({ value: o, label: o === "INCIDENT" ? "Incident" : "Service request" }));
    return meta.source ? (options[meta.source] ?? []) : [];
  };

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <input type="hidden" name={name} value={JSON.stringify({ match, conditions })} />
      <div className="flex items-center gap-2 text-sm">
        <span>Match</span>
        <select value={match} onChange={(e) => setMatch(e.target.value as Criteria["match"])} className="rounded border border-slate-300 px-2 py-1" aria-label="Match all or any conditions">
          <option value="all">all</option>
          <option value="any">any</option>
        </select>
        <span>of these conditions{conditions.length === 0 ? " (none: applies to every request)" : ""}</span>
      </div>
      {conditions.map((c, i) => {
        const meta = fieldMeta(c.field);
        const needsValue = c.operator !== "isEmpty" && c.operator !== "isNotEmpty";
        const values = Array.isArray(c.value) ? c.value : c.value ? [c.value] : [];
        return (
          <div key={i} className="flex flex-wrap items-start gap-2 text-sm">
            <select
              value={c.field}
              aria-label="Field"
              onChange={(e) => {
                const field = e.target.value as CriteriaField;
                update(i, { field, operator: operatorsFor(field)[0], value: fieldMeta(field).type === "text" ? "" : [] });
              }}
              className="rounded border border-slate-300 px-2 py-1"
            >
              {EDITABLE_FIELDS.map((f) => (
                <option key={f} value={f}>
                  {fieldMeta(f).label}
                </option>
              ))}
            </select>
            <select value={c.operator} aria-label="Operator" onChange={(e) => update(i, { operator: e.target.value as Operator })} className="rounded border border-slate-300 px-2 py-1">
              {operatorsFor(c.field).map((o) => (
                <option key={o} value={o}>
                  {OPERATORS[o]}
                </option>
              ))}
            </select>
            {needsValue ? (
              meta.type === "text" ? (
                <input
                  value={typeof c.value === "string" ? c.value : ""}
                  onChange={(e) => update(i, { value: e.target.value })}
                  aria-label="Value"
                  className="w-64 rounded border border-slate-300 px-2 py-1"
                />
              ) : (
                <select
                  multiple
                  value={values}
                  aria-label="Values"
                  onChange={(e) => update(i, { value: [...e.target.selectedOptions].map((o) => o.value) })}
                  className="h-24 min-w-56 rounded border border-slate-300 px-2 py-1"
                >
                  {valueOptions(c.field).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )
            ) : null}
            <button type="button" onClick={() => setConditions((cs) => cs.filter((_, j) => j !== i))} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label="Remove condition">
              ✕
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => setConditions((cs) => [...cs, { field: "priorityId", operator: "is", value: [] }])}
        className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50"
      >
        + Add condition
      </button>
      {conditions.some((c) => fieldMeta(c.field).type !== "text") ? (
        <p className="text-xs text-slate-500">Hold Ctrl (or Cmd) to pick several values; any of them matches.</p>
      ) : null}
    </div>
  );
}
