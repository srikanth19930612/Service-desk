"use client";

// The reference's "New custom view" on the change, release and problem lists: a name, rows of column,
// operator and value joined by AND or OR, and whether the view is private. Apply filters the
// list through its address; Save keeps the view and opens it.
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { ListFilterPlus, Minus, Plus } from "lucide-react";
import { cx } from "@/components/ui";
import type { BuilderField, ViewModule } from "@/lib/custom-view-catalogues";
import type { FormState } from "@/lib/form";
import { CRITERIA_PARAM, isRangeOperator, needsValue, NUMBER_OPS, operatorLabel, PERIODS, type Condition, type Criteria, type Operator } from "@/lib/record-criteria";

const TEXT_OPS: Operator[] = ["is", "isNot", "contains", "notContains", "startsWith", "endsWith", "isEmpty", "isNotEmpty"];
const DATE_OPS: Operator[] = ["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"];
const noEmpty = (ops: Operator[]) => ops.filter((o) => needsValue(o));
/** Phase 223: a number column, or a number additional field. */
const isNumber = (f: BuilderField | undefined) => f?.kind === "number" || f?.kind === "worked" || (f?.kind === "custom" && f.customKind === "number");
/** Phase 264: a date column, or a date additional field (days and periods alike). */
const isDate = (f: BuilderField | undefined) => f?.kind === "date" || (f?.kind === "custom" && f.customKind === "date");

/** The operators a column takes (the same rules as the server's `operatorsFor`). */
function opsFor(f: BuilderField | undefined): Operator[] {
  if (!f) return TEXT_OPS;
  switch (f.kind) {
    case "text":
      return f.nullable === false ? noEmpty(TEXT_OPS) : TEXT_OPS;
    case "date":
      return f.nullable === false ? noEmpty(DATE_OPS) : DATE_OPS;
    case "number":
      return f.nullable === false ? noEmpty(NUMBER_OPS) : NUMBER_OPS;
    case "worked":
      return f.nullable ? NUMBER_OPS : noEmpty(NUMBER_OPS);
    case "ref":
      return f.nullable === false ? ["is", "isNot"] : ["is", "isNot", "isEmpty", "isNotEmpty"];
    case "choice":
    case "rule":
      return ["is", "isNot"];
    case "flag":
      return ["is"];
    case "custom":
      // As the server's customOperators: text gets the text operators, a box is ticked or not, a
      // number is compared as a number (Phase 223), a date as days (Phase 264).
      return f.customKind === "flag"
        ? ["is"]
        : f.customKind === "text" || !f.customKind
          ? TEXT_OPS
          : f.customKind === "number"
            ? NUMBER_OPS
            : f.customKind === "date"
              ? DATE_OPS
              : ["is", "isNot", "isEmpty", "isNotEmpty"];
  }
}

/** A value control holds several picks (any of them matches). */
const isMulti = (f: BuilderField | undefined) => f?.kind === "ref" || f?.kind === "choice" || f?.kind === "rule";
const valuesOf = (c: Condition) => (Array.isArray(c.value) ? c.value : c.value ? [c.value] : []);
const blank = (field: string): Condition => ({ field, operator: "is", value: undefined });

const control = "h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text";
const DAY = "day";

export function CustomViewBuilder({
  module,
  fields,
  initial,
  keep,
  action,
  open = false,
  editing = false,
  basePath,
  privateOnly = false,
}: {
  /** The console list the view belongs to; a list elsewhere gives `basePath` instead. */
  module?: ViewModule;
  /** Phase 340: where Apply opens the result (the portal's requests), when it is not `/${module}`. */
  basePath?: string;
  /** Phase 340: every view is private (the portal's), so there is no choice to make. */
  privateOnly?: boolean;
  fields: BuilderField[];
  initial: { name: string; criteria: Criteria; isPublic: boolean };
  /** The list's layout, rows per page and order, kept by Apply and Save. */
  keep: Record<string, string>;
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  open?: boolean;
  /** Editing a saved view of the person's own (Save changes it); otherwise Save makes a new one. */
  editing?: boolean;
}) {
  const router = useRouter();
  const details = useRef<HTMLDetailsElement>(null);
  const [name, setName] = useState(initial.name);
  const [match, setMatch] = useState<Criteria["match"]>(initial.criteria.match);
  const [rows, setRows] = useState<Condition[]>(initial.criteria.conditions.length ? initial.criteria.conditions : [blank(fields[0]?.key ?? "title")]);
  const [isPrivate, setPrivate] = useState(!initial.isPublic);
  const [problem, setProblem] = useState<string | null>(null);
  const [state, formAction, pending] = useActionState(action, undefined);
  // Opened for editing from the view menu: the navigation there closes every menu (MenuCloser)
  // once this has mounted, so open it again on the next tick.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      if (details.current) details.current.open = true;
    }, 0);
    return () => clearTimeout(t);
  }, [open]);

  const fieldOf = (key: string) => fields.find((f) => f.key === key);
  const update = (i: number, patch: Partial<Condition>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const criteria: Criteria = { match, conditions: rows };

  /** The first row that is not ready, in words; null when all are. */
  const check = () => {
    for (const [i, r] of rows.entries()) {
      const f = fieldOf(r.field);
      if (!f) return `Row ${i + 1}: pick a column.`;
      if (!needsValue(r.operator)) continue;
      // "A day…" without the day picked is not a value yet.
      const vs = valuesOf(r).filter((v) => v && v !== DAY);
      const want = (isDate(f) || isNumber(f)) && isRangeOperator(r.operator) ? 2 : 1;
      if (vs.length < want) return `Row ${i + 1}: ${want === 2 ? (isNumber(f) ? "enter both numbers" : "pick both dates") : "enter a value"}.`;
      if (isNumber(f) && vs.some((v) => !Number.isFinite(Number(v)))) return `Row ${i + 1}: enter a number.`;
      if (f.integer && vs.some((v) => !Number.isInteger(Number(v)))) return `Row ${i + 1}: enter a whole number.`;
    }
    return null;
  };
  const query = () => {
    const p = new URLSearchParams(Object.entries(keep).filter(([, v]) => v));
    p.set(CRITERIA_PARAM, JSON.stringify(criteria));
    return p;
  };

  return (
    <details ref={details} data-menu="custom-view" className="relative" open={open}>
      <summary
        title={editing ? "Edit this view" : "New custom view"}
        aria-label={editing ? "Edit this view" : "New custom view"}
        className="flex h-7 w-7 cursor-pointer list-none items-center justify-center rounded-md text-indigo-700 hover:bg-indigo-50 [&::-webkit-details-marker]:hidden"
      >
        <ListFilterPlus className="h-4 w-4" aria-hidden />
      </summary>
      <form
        action={formAction}
        onSubmit={(e) => {
          // Phase 507: sent by hand, as ActionForm does. React empties a form it sent itself, and the drop-downs then showed their first choice.
          e.preventDefault();
          const p = check();
          setProblem(p);
          if (p) return;
          const data = new FormData(e.currentTarget);
          startTransition(() => formAction(data));
        }}
        aria-label={editing ? "Edit view" : "New custom view"}
        className="absolute left-0 z-40 mt-1.5 w-[min(46rem,calc(100vw-2rem))] space-y-3 rounded-md border border-sd-border bg-white p-3 shadow-pop"
      >
        <input type="hidden" name="criteria" value={JSON.stringify(criteria)} />
        <input type="hidden" name="keep" value={new URLSearchParams(Object.entries(keep).filter(([, v]) => v)).toString()} />
        <label className="block max-w-xs">
          <span className="sr-only">View name</span>
          <input name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Custom view name" aria-label="View name" className={cx(control, "w-full")} />
        </label>
        <label className="flex flex-wrap items-center gap-2 text-[0.8667rem] text-sd-muted">
          Show records that match
          <select value={match} onChange={(e) => setMatch(e.target.value === "any" ? "any" : "all")} aria-label="Match" className={control}>
            <option value="all">all of the conditions (AND)</option>
            <option value="any">any of the conditions (OR)</option>
          </select>
        </label>
        <ol className="space-y-2">
          {rows.map((r, i) => {
            const f = fieldOf(r.field);
            const ops = opsFor(f);
            const vs = valuesOf(r);
            const n = i + 1;
            return (
              <li key={i} className="flex flex-wrap items-start gap-2 rounded-md border border-sd-border bg-slate-50/60 p-2">
                <span className="w-9 pt-1.5 text-center text-[0.75rem] font-semibold text-indigo-700">{i === 0 ? "" : match === "any" ? "OR" : "AND"}</span>
                <select
                  value={f ? r.field : ""}
                  aria-label={`Column ${n}`}
                  onChange={(e) => update(i, { field: e.target.value, operator: opsFor(fieldOf(e.target.value))[0], value: undefined })}
                  className={cx(control, "max-w-[12rem]")}
                >
                  {f ? null : <option value="">Pick a column</option>}
                  {fields.filter((x) => x.kind !== "custom").map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.label}
                    </option>
                  ))}
                  {fields.some((x) => x.kind === "custom") ? (
                    <optgroup label="Additional fields">
                      {fields.filter((x) => x.kind === "custom").map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
                <select value={r.operator} aria-label={`Operator ${n}`} onChange={(e) => update(i, { operator: e.target.value as Operator, value: undefined })} className={control}>
                  {/* A saved view keeps an operator the column no longer offers (Phase 264: a date field's "contains"). */}
                  {(ops.includes(r.operator) || !f ? ops : [r.operator, ...ops]).map((o) => (
                    <option key={o} value={o}>
                      {operatorLabel(o, isNumber(f))}
                    </option>
                  ))}
                </select>
                {needsValue(r.operator) && f ? <ValueControl field={f} operator={r.operator} values={vs} n={n} onChange={(value) => update(i, { value })} /> : null}
                <span className="ml-auto flex gap-1">
                  <button
                    type="button"
                    aria-label={`Remove condition ${n}`}
                    title="Remove this condition"
                    disabled={rows.length === 1}
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                    className="flex h-7 w-7 items-center justify-center rounded border border-sd-input bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={`Add a condition after ${n}`}
                    title="Add a condition"
                    disabled={rows.length >= 20}
                    onClick={() => setRows((rs) => [...rs.slice(0, i + 1), blank(fields[0]?.key ?? "title"), ...rs.slice(i + 1)])}
                    className="flex h-7 w-7 items-center justify-center rounded border border-sd-input bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
        {privateOnly ? (
          <p className="text-[0.8125rem] text-sd-muted">Only you see this view.</p>
        ) : (
          <label className="flex items-center gap-2 text-[0.8667rem] text-sd-text">
            <input type="checkbox" name="private" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} className="h-4 w-4 accent-indigo-600" />
            Make this view private (only you see it)
          </label>
        )}
        {problem || state?.error ? (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[0.8667rem] text-red-800">
            {problem ?? state?.error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 border-t border-sd-border pt-3">
          <button
            type="button"
            onClick={() => {
              const p = check();
              setProblem(p);
              if (!p) {
                if (details.current) details.current.open = false;
                router.push(`${basePath ?? `/${module}`}?${query()}`);
              }
            }}
            className="h-[2rem] rounded-md border border-indigo-600 px-3 text-[0.8667rem] font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            Apply
          </button>
          <button type="submit" disabled={pending} className="h-[2rem] rounded-md bg-indigo-600 px-3 text-[0.8667rem] font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
            {pending ? "Saving…" : editing ? "Save changes" : "Save"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (details.current) details.current.open = false;
            }}
            className="h-[2rem] rounded-md px-3 text-[0.8667rem] text-sd-muted hover:bg-slate-100"
          >
            Cancel
          </button>
          <span className="text-[0.75rem] text-sd-muted">Apply shows the result; Save keeps the view in the view list.</span>
        </div>
      </form>
    </details>
  );
}

/** The value part of a row: text, one or more picks, yes or no, a date (a day or a period), or a number. */
function ValueControl({ field, operator, values, n, onChange }: { field: BuilderField; operator: Operator; values: string[]; n: number; onChange: (v: Condition["value"]) => void }) {
  if (isNumber(field)) {
    // Phase 223: a number, or the two ends of a range in either order.
    const step = field.integer ? 1 : "any";
    const box = (i: number, label: string) => (
      <input
        type="number"
        step={step}
        inputMode="decimal"
        value={values[i] ?? ""}
        aria-label={label}
        onChange={(e) => onChange(isRangeOperator(operator) ? (i === 0 ? [e.target.value, values[1] ?? ""] : [values[0] ?? "", e.target.value]) : e.target.value)}
        className={cx(control, "w-32")}
      />
    );
    return isRangeOperator(operator) ? (
      <span className="flex flex-wrap items-center gap-1 text-[0.8667rem] text-sd-muted">
        {box(0, `From ${n}`)}
        and
        {box(1, `To ${n}`)}
      </span>
    ) : (
      box(0, `Value ${n}`)
    );
  }
  // Phase 264: a date additional field as a date column (a saved view's old "contains" stays text).
  if (isDate(field) && DATE_OPS.includes(operator)) {
    const pair = operator === "between" || operator === "notBetween";
    if (pair) {
      return (
        <span className="flex flex-wrap items-center gap-1 text-[0.8667rem] text-sd-muted">
          <input type="date" value={values[0] ?? ""} aria-label={`From ${n}`} onChange={(e) => onChange([e.target.value, values[1] ?? ""])} className={control} />
          and
          <input type="date" value={values[1] ?? ""} aria-label={`To ${n}`} onChange={(e) => onChange([values[0] ?? "", e.target.value])} className={control} />
        </span>
      );
    }
    const v = values[0] ?? "";
    const isDay = /^\d{4}-\d{2}-\d{2}$/.test(v) || v === DAY;
    return (
      <span className="flex flex-wrap items-center gap-1">
        <select value={isDay ? DAY : v} aria-label={`Period ${n}`} onChange={(e) => onChange(e.target.value === DAY ? DAY : e.target.value)} className={control}>
          <option value="">Pick a period or a day</option>
          {(Object.keys(PERIODS) as (keyof typeof PERIODS)[]).map((p) => (
            <option key={p} value={p}>
              {PERIODS[p]}
            </option>
          ))}
          <option value={DAY}>A day…</option>
        </select>
        {isDay ? <input type="date" value={v === DAY ? "" : v} aria-label={`Day ${n}`} onChange={(e) => onChange(e.target.value || DAY)} className={control} /> : null}
      </span>
    );
  }
  if (field.kind === "flag") {
    return (
      <select value={values[0] ?? ""} aria-label={`Value ${n}`} onChange={(e) => onChange(e.target.value)} className={control}>
        <option value="">Pick one</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    );
  }
  if (isMulti(field)) {
    const options = field.options ?? [];
    const known = new Set(options.map((o) => o.value));
    return (
      <select
        multiple
        value={values}
        aria-label={`Values ${n}`}
        title="Click each one you want; any of them matches"
        onChange={(e) => onChange([...e.target.selectedOptions].map((o) => o.value))}
        // Its own height: the single-line controls' fixed height would squash the list.
        className="h-24 min-w-[14rem] rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem] text-sd-text"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {values.filter((v) => !known.has(v)).map((v) => (
          <option key={v} value={v}>
            (removed)
          </option>
        ))}
      </select>
    );
  }
  if (field.options) {
    return (
      <select value={values[0] ?? ""} aria-label={`Value ${n}`} onChange={(e) => onChange(e.target.value)} className={control}>
        <option value="">Pick one</option>
        {field.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      type={field.customKind === "number" ? "number" : "text"}
      value={values[0] ?? ""}
      aria-label={`Value ${n}`}
      maxLength={200}
      onChange={(e) => onChange(e.target.value)}
      className={cx(control, "w-56")}
    />
  );
}
