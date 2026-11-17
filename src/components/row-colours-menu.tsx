"use client";
// The reference's Row Color Settings: a toolbar menu with the two switches (the list, and the
// Template View too) and what the colours are, and an editor to set them: the field the rows are
// coloured by, a colour per value, a default colour for the rest, the columns it applies to and
// the opacity, with a preview. Each person's own.
import { Palette, Plus, X } from "lucide-react";
import { useActionState, useRef, useState } from "react";
import { saveRowColoursAction, setRowColoursOnAction } from "@/app/(console)/row-colours-actions";
import { ActionForm, FieldError } from "@/components/action-form";
import { listToolButton } from "@/components/screens";
import { cx } from "@/components/ui";
import { colourApplies, colourStyle, MAX_COLOUR_RULES, templateViewLabel, type RowColourList, type RowColourPrefs } from "@/lib/row-colours";
import type { ColourValue } from "@/lib/row-colours-values";

const iconTool = "inline-flex h-[1.6667rem] w-[1.6667rem] items-center justify-center rounded text-slate-600 hover:bg-slate-100";
/** Colours offered first for a new value, in turn. */
const PALETTE = ["#f02a2a", "#f5a623", "#22a06b", "#2f80ed", "#9b51e0", "#e91e8c", "#0f9fa8", "#8d6e63"];

type Props = {
  list: RowColourList;
  prefs: RowColourPrefs;
  fields: readonly { key: string; label: string }[];
  values: Record<string, ColourValue[]>;
  columns: { key: string; label: string }[];
};

function Switch({ list, which, on, disabled, label }: { list: RowColourList; which: "list" | "template"; on: boolean; disabled?: boolean; label: string }) {
  const [state, action, pending] = useActionState(async () => setRowColoursOnAction(list, which, !on), undefined);
  return (
    <form action={action} className="flex items-center gap-2">
      <button
        type="submit"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled || pending}
        className={cx("relative h-4 w-7 shrink-0 rounded-full transition-colors disabled:opacity-40", on ? "bg-indigo-600" : "bg-slate-300")}
      >
        <span className={cx("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all", on ? "left-3.5" : "left-0.5")} />
      </button>
      <span className={cx(disabled && "text-sd-muted")}>{label}</span>
      {state?.error ? <span role="alert" className="text-red-600">{state.error}</span> : null}
    </form>
  );
}

function Swatch({ colour }: { colour: string | null }) {
  return colour ? (
    <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-300 align-middle" style={{ backgroundColor: colour }} aria-label={colour} title={colour} />
  ) : (
    <span className="text-sd-muted">None</span>
  );
}

export function RowColoursMenu(props: Props) {
  const { list, prefs, fields, values, columns } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  // Phase 231: the editor exists only while open, so its labels (the list's column names) are not
  // on the page otherwise; each opening starts from the saved colours.
  const [editing, setEditing] = useState(false);
  const byLabel = fields.find((f) => f.key === prefs.by)?.label ?? prefs.by;
  const nameOf = (id: string) => values[prefs.by]?.find((v) => v.id === id)?.name ?? "Removed value";
  const applies = prefs.columns.length ? prefs.columns.map((k) => columns.find((c) => c.key === k)?.label ?? k).join(", ") : "All Columns";
  return (
    <>
      <details data-menu="row-colours" className="relative">
        <summary title="Row colours" aria-label="Row colours" className={cx(iconTool, "cursor-pointer list-none", prefs.list && "text-indigo-700")}>
          <Palette className="h-4 w-4" aria-hidden />
        </summary>
        <div className="absolute right-0 z-30 mt-1 w-80 rounded-md border border-sd-border bg-white text-[0.8667rem] shadow-lg">
          <div className="space-y-2 border-b border-sd-border bg-sd-canvas p-3">
            <Switch list={list} which="list" on={prefs.list} label="Row colours" />
            <Switch list={list} which="template" on={prefs.template} disabled={!prefs.list} label={templateViewLabel(list)} />
          </div>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-2 p-3">
            <dt className="text-sd-muted">Colour based on</dt>
            <dd>{byLabel}</dd>
            {prefs.rules.length ? (
              <>
                <dt className="text-sd-muted">Colours</dt>
                <dd className="space-y-1">
                  {prefs.rules.map((r) => (
                    <span key={r.value} className="flex items-center gap-1.5">
                      <Swatch colour={r.colour} /> {nameOf(r.value)}
                    </span>
                  ))}
                </dd>
              </>
            ) : null}
            <dt className="text-sd-muted">Default colour</dt>
            <dd>
              <Swatch colour={prefs.fallback} />
            </dd>
            <dt className="text-sd-muted">Applies to</dt>
            <dd>{applies}</dd>
            <dt className="text-sd-muted">Opacity</dt>
            <dd>{prefs.opacity}%</dd>
          </dl>
          <div className="border-t border-sd-border p-2 text-center">
            <button
              type="button"
              className="text-indigo-700 hover:underline"
              onClick={() => {
                setEditing(true);
                dialog.current?.showModal();
              }}
            >
              Edit row colours
            </button>
          </div>
        </div>
      </details>
      <dialog ref={dialog} onClose={() => setEditing(false)} aria-labelledby={`${list}-colours-title`} className="w-[min(56rem,94vw)] rounded-lg p-0 text-[0.8667rem] shadow-xl backdrop:bg-black/30">
        <div className="flex items-center justify-between border-b border-sd-border px-4 py-2.5">
          <h2 id={`${list}-colours-title`} className="font-semibold">
            Row colours
          </h2>
          <button type="button" aria-label="Close" className={iconTool} onClick={() => dialog.current?.close()}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {editing ? (
          <ActionForm action={saveRowColoursAction.bind(null, list)} hideSubmit className="p-4">
            <Editor {...props} onCancel={() => dialog.current?.close()} />
          </ActionForm>
        ) : null}
      </dialog>
    </>
  );
}

function Editor({ prefs, fields, values, columns, onCancel }: Props & { onCancel: () => void }) {
  const [by, setBy] = useState(prefs.by);
  const [rules, setRules] = useState(() => prefs.rules.map((r, i) => ({ ...r, key: i })));
  const [nextKey, setNextKey] = useState(prefs.rules.length);
  const [fallbackOn, setFallbackOn] = useState(prefs.fallback !== null);
  const [fallback, setFallback] = useState(prefs.fallback ?? "#94a3b8");
  const [picked, setPicked] = useState<string[]>(prefs.columns);
  const [opacity, setOpacity] = useState(prefs.opacity);
  // Values the field offers now, plus any already coloured that were since turned off.
  const offered = (values[by] ?? []).filter((v) => v.active || rules.some((r) => r.value === v.id));
  const label = (id: string) => offered.find((v) => v.id === id)?.name ?? "Choose a value";
  const shownColumns = columns.filter((c) => c.key !== "select" && c.key !== "actions").slice(0, 6);
  const preview = { rules, fallback: fallbackOn ? fallback : null, columns: picked };
  const styleFor = (colour: string | null, key: string) => (colour && colourApplies({ ...prefs, ...preview, by, opacity }, key) ? colourStyle(colour, opacity) : undefined);

  return (
    <div className="grid gap-4 md:grid-cols-[22rem_1fr]">
      <div className="space-y-4">
        <label className="flex items-center gap-2">
          <span className="w-36 text-sd-label">Row colour based on</span>
          <select
            name="by"
            value={by}
            onChange={(e) => {
              setBy(e.target.value);
              setRules([]);
            }}
            className="h-7 flex-1 rounded border border-sd-input bg-white px-1.5"
          >
            {fields.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <FieldError name="by" />
        <fieldset className="space-y-2">
          <legend className="sr-only">Colours per value</legend>
          {rules.map((r, i) => (
            <div key={r.key} className="flex items-center gap-2" data-rule>
              <select
                name="ruleValue"
                aria-label={`Value ${i + 1}`}
                value={r.value}
                onChange={(e) => setRules(rules.map((x) => (x.key === r.key ? { ...x, value: e.target.value } : x)))}
                className="h-7 flex-1 rounded border border-sd-input bg-white px-1.5"
              >
                <option value="">Choose a value</option>
                {offered.map((v) => (
                  <option key={v.id} value={v.id} disabled={rules.some((x) => x.key !== r.key && x.value === v.id)}>
                    {v.name}
                    {v.active ? "" : " (inactive)"}
                  </option>
                ))}
              </select>
              <input
                type="color"
                name="ruleColour"
                aria-label={`Colour for value ${i + 1}`}
                value={r.colour}
                onChange={(e) => setRules(rules.map((x) => (x.key === r.key ? { ...x, colour: e.target.value } : x)))}
                className="h-7 w-9 cursor-pointer rounded border border-sd-input bg-white p-0.5"
              />
              <button type="button" aria-label={`Remove value ${i + 1}`} className={iconTool} onClick={() => setRules(rules.filter((x) => x.key !== r.key))}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <label className="flex flex-1 items-center gap-2 rounded border border-sd-input bg-sd-canvas px-2 py-1">
              <input type="checkbox" name="fallbackOn" checked={fallbackOn} onChange={(e) => setFallbackOn(e.target.checked)} />
              Default colour
            </label>
            <input
              type="color"
              name="fallback"
              aria-label="Default colour value"
              value={fallback}
              disabled={!fallbackOn}
              onChange={(e) => setFallback(e.target.value)}
              className="h-7 w-9 cursor-pointer rounded border border-sd-input bg-white p-0.5 disabled:opacity-40"
            />
            <span className="w-6" />
          </div>
          <p className="text-[0.7333rem] text-sd-muted">The default colour goes on rows whose value has no colour of its own.</p>
          {rules.length < MAX_COLOUR_RULES ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-indigo-700 hover:underline"
              onClick={() => {
                setRules([...rules, { key: nextKey, value: "", colour: PALETTE[rules.length % PALETTE.length] }]);
                setNextKey(nextKey + 1);
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden /> Add colour
            </button>
          ) : null}
          <FieldError name="rules" />
          <FieldError name="fallback" />
        </fieldset>
        <fieldset>
          <legend className="mb-1 font-semibold">Applies to</legend>
          <p className="mb-1 text-[0.7333rem] text-sd-muted">{picked.length ? `${picked.length} chosen` : "None ticked: all columns."}</p>
          <div className="grid max-h-40 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto rounded border border-sd-border p-2">
            {columns.map((c) => (
              <label key={c.key} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  name="column"
                  value={c.key}
                  checked={picked.includes(c.key)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, c.key] : picked.filter((k) => k !== c.key))}
                />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2">
          <span className="w-16 text-sd-label">Opacity</span>
          <input type="number" name="opacity" min={0} max={100} step={1} value={opacity} aria-label="Opacity (%)" onChange={(e) => setOpacity(Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))))} className="h-7 w-16 rounded border border-sd-input bg-white px-1.5" />
          %
          <input type="range" min={0} max={100} value={opacity} aria-hidden tabIndex={-1} onChange={(e) => setOpacity(Number(e.target.value))} className="flex-1 accent-indigo-600" />
        </label>
        <FieldError name="opacity" />
        <div className="flex gap-2">
          <button className="inline-flex h-7 items-center rounded bg-indigo-600 px-3 font-semibold text-white hover:bg-indigo-700">Save</button>
          <button type="button" className={listToolButton} onClick={onCancel}>
            Cancel
          </button>
          <button name="op" value="reset" className={cx(listToolButton, "ml-auto")}>
            Reset
          </button>
        </div>
      </div>
      <div>
        <h3 className="mb-1 font-semibold">Preview</h3>
        <p className="mb-2 rounded bg-sky-50 px-2 py-1.5 text-[0.7333rem] text-sky-900">Saving turns row colours on. The colours are yours alone and show the same in the light and dark themes.</p>
        <div className="overflow-x-auto rounded border border-sd-border">
          <table data-preview className="min-w-full text-[0.8rem]">
            <thead className="bg-sd-canvas text-left text-sd-muted">
              <tr>
                {shownColumns.map((c) => (
                  <th key={c.key} className="px-2 py-1.5 font-semibold">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...rules.map((r) => ({ key: `r${r.key}`, colour: r.colour, name: r.value ? label(r.value) : "Choose a value" })), { key: "other", colour: fallbackOn ? fallback : null, name: "Other values" }].map((row) => (
                <tr key={row.key} className="border-t border-sd-border">
                  {shownColumns.map((c, i) => (
                    <td key={c.key} className="px-2 py-1.5" style={styleFor(row.colour, c.key)}>
                      {i === 1 ? row.name : c.label}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
