"use client";

import { useState } from "react";
import {
  CRITERIA_FIELDS,
  DATE_OPERATORS,
  isCustomField,
  isRange,
  LIST_OPERATORS,
  NUMBER_OPERATORS,
  operatorWord,
  REF_OPERATORS,
  TEXT_OPERATORS,
  type Condition,
  type Criteria,
  type CriteriaField,
  type CustomCriteriaField,
  type Operator,
} from "@/lib/requests/criteria";

import { withParentNames } from "@/lib/requests/category-choices";

type Option = { value: string; label: string };
export type CriteriaOptions = Record<string, Option[]>;
/**
 * An additional request field conditions can test. `choices` are its options (pick lists, check
 * boxes); `number` marks a number field, which takes the comparisons (Phase 224); `date` a date
 * field, which compares days (Phase 264).
 */
export type CriteriaCustomField = { key: string; label: string; choices?: Option[]; number?: boolean; date?: boolean };

type Field = CriteriaField | CustomCriteriaField;

const EDITABLE_FIELDS = (Object.keys(CRITERIA_FIELDS) as CriteriaField[]).filter((f) => {
  const meta = CRITERIA_FIELDS[f];
  return !("source" in meta && meta.source === "user");
});

/** Edits a criteria object and posts it as JSON in a hidden input named `name`. */
export function CriteriaEditor({
  name,
  initial,
  options,
  customFields = [],
  fields,
}: {
  name: string;
  initial: Criteria;
  options: CriteriaOptions;
  /** Only these standard fields can be tested (default: every request field). */
  fields?: CriteriaField[];
  customFields?: CriteriaCustomField[];
}) {
  const [match, setMatch] = useState<Criteria["match"]>(initial.match);
  const [conditions, setConditions] = useState<Condition[]>(initial.conditions);

  const custom = (f: Field) => (isCustomField(f) ? customFields.find((c) => `cf.${c.key}` === f) : undefined);
  // Free text unless the field has a fixed list of values.
  const typeOf = (f: Field) => (CRITERIA_FIELDS[f as CriteriaField] as { type: string }).type;
  const isText = (f: Field) => (isCustomField(f) ? !custom(f)?.choices : typeOf(f) === "text" || typeOf(f) === "list");
  const isNumber = (f: Field) => isCustomField(f) && Boolean(custom(f)?.number);
  const isDate = (f: Field) => isCustomField(f) && Boolean(custom(f)?.date);
  const operatorsFor = (f: Field): Operator[] =>
    isCustomField(f)
      ? custom(f)?.choices
        ? REF_OPERATORS
        : isNumber(f)
          ? NUMBER_OPERATORS
          : isDate(f)
            ? DATE_OPERATORS
            : TEXT_OPERATORS
      : typeOf(f) === "list"
        ? LIST_OPERATORS
        : isText(f)
          ? TEXT_OPERATORS
          : REF_OPERATORS;
  /** The empty value a field and operator start from: two numbers for a range, text, or picks. */
  const blankValue = (f: Field, op: Operator): Condition["value"] => (isRange(op) ? ["", ""] : isText(f) ? "" : []);
  const valueOptions = (f: Field): Option[] => {
    if (isCustomField(f)) return custom(f)?.choices ?? [];
    const meta = CRITERIA_FIELDS[f] as { type: string; source?: string; options?: readonly string[] };
    if (meta.type === "enum") return (meta.options ?? []).map((o) => ({ value: o, label: o === "INCIDENT" ? "Incident" : "Service request" }));
    // Phase 490: these lists stand alone, so a name used under several parents says which one it is.
    if (meta.source === "subCategory" || meta.source === "item") return withParentNames(options, meta.source);
    return meta.source ? (options[meta.source] ?? []) : [];
  };
  const update = (i: number, patch: Partial<Condition>) => setConditions((cs) => cs.map((c, j) => (j === i ? ({ ...c, ...patch } as Condition) : c)));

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
        const needsValue = c.operator !== "isEmpty" && c.operator !== "isNotEmpty";
        const values = Array.isArray(c.value) ? c.value : c.value ? [c.value] : [];
        const unknown = isCustomField(c.field) && !custom(c.field);
        return (
          <div key={i} className="flex flex-wrap items-start gap-2 text-sm">
            <select
              value={c.field}
              aria-label="Field"
              onChange={(e) => {
                const field = e.target.value as Field;
                update(i, { field, operator: operatorsFor(field)[0], value: blankValue(field, operatorsFor(field)[0]) });
              }}
              className="rounded border border-slate-300 px-2 py-1"
            >
              {EDITABLE_FIELDS.filter((f) => !fields || fields.includes(f)).map((f) => (
                <option key={f} value={f}>
                  {CRITERIA_FIELDS[f].label}
                </option>
              ))}
              {customFields.length ? (
                <optgroup label="Additional fields">
                  {customFields.map((f) => (
                    <option key={f.key} value={`cf.${f.key}`}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {unknown ? <option value={c.field}>{c.field} (no longer exists)</option> : null}
            </select>
            <select
              value={c.operator}
              aria-label="Operator"
              onChange={(e) => {
                const operator = e.target.value as Operator;
                // A range holds two numbers, the other operators one value: start afresh when that changes.
                update(i, isRange(operator) === isRange(c.operator) ? { operator } : { operator, value: blankValue(c.field, operator) });
              }}
              className="rounded border border-slate-300 px-2 py-1"
            >
              {/* A saved condition keeps its operator even when the field no longer offers it (a number or date field's "contains"). */}
              {(operatorsFor(c.field).includes(c.operator) ? operatorsFor(c.field) : [c.operator, ...operatorsFor(c.field)]).map((o) => (
                <option key={o} value={o}>
                  {operatorWord(o, isDate(c.field))}
                </option>
              ))}
            </select>
            {needsValue ? (
              isDate(c.field) && DATE_OPERATORS.includes(c.operator) ? (
                // Phase 264: a day, or the two days of a range in either order.
                isRange(c.operator) ? (
                  <span className="flex items-center gap-1 text-slate-500">
                    <input type="date" value={values[0] ?? ""} onChange={(e) => update(i, { value: [e.target.value, values[1] ?? ""] })} aria-label="From" className="rounded border border-slate-300 px-2 py-1" />
                    and
                    <input type="date" value={values[1] ?? ""} onChange={(e) => update(i, { value: [values[0] ?? "", e.target.value] })} aria-label="To" className="rounded border border-slate-300 px-2 py-1" />
                  </span>
                ) : (
                  <input type="date" value={typeof c.value === "string" ? c.value : ""} onChange={(e) => update(i, { value: e.target.value })} aria-label="Value" className="rounded border border-slate-300 px-2 py-1" />
                )
              ) : isNumber(c.field) && (isRange(c.operator) || NUMBER_OPERATORS.includes(c.operator)) ? (
                isRange(c.operator) ? (
                  <span className="flex items-center gap-1 text-slate-500">
                    <input type="number" step="any" value={values[0] ?? ""} onChange={(e) => update(i, { value: [e.target.value, values[1] ?? ""] })} aria-label="From" className="w-28 rounded border border-slate-300 px-2 py-1" />
                    and
                    <input type="number" step="any" value={values[1] ?? ""} onChange={(e) => update(i, { value: [values[0] ?? "", e.target.value] })} aria-label="To" className="w-28 rounded border border-slate-300 px-2 py-1" />
                  </span>
                ) : (
                  <input type="number" step="any" value={typeof c.value === "string" ? c.value : ""} onChange={(e) => update(i, { value: e.target.value })} aria-label="Value" className="w-40 rounded border border-slate-300 px-2 py-1" />
                )
              ) : isText(c.field) ? (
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
                  {/* Phase 291: a value picked before and no longer offered stays shown and picked. */}
                  {values
                    .filter((v) => v && !valueOptions(c.field).some((o) => o.value === v))
                    .map((v) => (
                      <option key={`gone-${v}`} value={v}>
                        {isCustomField(c.field) ? `${v} (removed)` : "A removed value"}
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
      {conditions.some((c) => !isText(c.field)) ? <p className="text-xs text-slate-500">Click each value you want; any of them matches.</p> : null}
    </div>
  );
}
