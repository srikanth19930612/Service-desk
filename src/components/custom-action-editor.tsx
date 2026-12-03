"use client";

import { useState } from "react";
import { WEBHOOK_METHODS, type ActionKind } from "@/lib/automation/actions";
import { SETTABLE_SOURCE } from "@/lib/automation/action-chosen";
import { SETTABLE_FIELDS, type SettableField } from "@/lib/requests/rules";

type Option = { value: string; label: string };
export type EditorOptions = {
  fields: Record<string, Option[]>;
  taskTemplates: Option[];
  checklistTemplates: Option[];
  users: Option[];
  /** Other custom actions (for a timer's follow-up actions). */
  actions: Option[];
};

type Opt = { value: string; label: string };
/** Phase 292: a choice made before and no longer offered (its record removed) stays shown and picked. */
export function removedOptions(values: (string | null | undefined)[], among: Opt[]) {
  return values
    .filter((v): v is string => Boolean(v) && !among.some((o) => o.value === v))
    .map((v) => (
      <option key={`gone-${v}`} value={v}>
        A removed value
      </option>
    ));
}

export const DEFAULTS: Record<ActionKind, Record<string, unknown>> = {
  NOTIFICATION: { to: ["technician"], subject: "[{{request.ref}}] {{request.subject}}", body: "{{request.link}}" },
  FIELD_UPDATE: { set: [{ field: "priorityId", value: "" }], override: true },
  TASK: { templateId: "", title: "", groupId: null, ownerId: null, dueInHours: null },
  CHECKLIST: { templateId: "" },
  APPROVAL: { approverIds: [], rule: "everyone" },
  WEBHOOK: { url: "", method: "POST", headers: [], params: [] },
  TIMER: { days: 0, hours: 1, minutes: 0, operationalHours: false, pauseAtStop: false, onAbort: [], onEnd: [], clearOnClose: true },
};

const input = "mt-1 block w-full rounded border border-slate-300 px-2 py-1 text-sm";
const small = "rounded border border-slate-300 px-2 py-1 text-sm";

type Pair = { name: string; value: string };

function Pairs({ label, rows, onChange, hint }: { label: string; rows: Pair[]; onChange: (rows: Pair[]) => void; hint?: string }) {
  return (
    <div>
      <div className="text-sm text-slate-600">{label}</div>
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
      {rows.map((r, i) => (
        <div key={i} className="mt-1 flex gap-2">
          <input aria-label={`${label} name`} value={r.name} placeholder="name" onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className={`${small} w-40`} />
          <input aria-label={`${label} value`} value={r.value} placeholder="value" onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} className={`${small} flex-1`} />
          <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="px-2 text-slate-500 hover:bg-slate-100" aria-label={`Remove ${label.toLowerCase()}`}>
            ✕
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...rows, { name: "", value: "" }])} className="mt-1 rounded-md border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-50">
        + Add
      </button>
    </div>
  );
}

/** Kind-specific settings of a custom action; posts JSON in a hidden input named `config`. */
export function CustomActionEditor({ kind, initial, options }: { kind: ActionKind; initial: Record<string, unknown> | null; options: EditorOptions }) {
  const [c, setC] = useState<Record<string, unknown>>({ ...DEFAULTS[kind], ...(initial ?? {}) });
  const set = (patch: Record<string, unknown>) => setC((x) => ({ ...x, ...patch }));
  const str = (k: string) => String(c[k] ?? "");
  const list = (k: string) => (Array.isArray(c[k]) ? (c[k] as string[]) : []);

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <input type="hidden" name="config" value={JSON.stringify(c)} />
      {kind === "NOTIFICATION" ? (
        <>
          <label className="block text-sm">
            <span className="text-slate-600">Send to (comma separated: requester, technician, group, role:Role name, or email addresses)</span>
            <input value={list("to").join(", ")} onChange={(e) => set({ to: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} className={input} />
          </label>
          <label className="block text-sm">
            <span className="text-slate-600">Subject</span>
            <input value={str("subject")} onChange={(e) => set({ subject: e.target.value })} className={input} />
          </label>
          <label className="block text-sm">
            <span className="text-slate-600">Message (placeholders such as {"{{request.ref}}"} and {"{{request.link}}"} work here)</span>
            <textarea value={str("body")} rows={5} onChange={(e) => set({ body: e.target.value })} className={input} />
          </label>
        </>
      ) : null}

      {kind === "FIELD_UPDATE" ? (
        <>
          {(c.set as { field: SettableField; value: string }[]).map((row, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
              <span>Set</span>
              <select aria-label="Field to set" value={row.field} onChange={(e) => set({ set: (c.set as unknown[]).map((x, j) => (j === i ? { field: e.target.value, value: "" } : x)) })} className={small}>
                {(Object.keys(SETTABLE_FIELDS) as SettableField[]).map((f) => (
                  <option key={f} value={f}>
                    {SETTABLE_FIELDS[f]}
                  </option>
                ))}
              </select>
              <span>to</span>
              <select aria-label="Value" value={row.value} onChange={(e) => set({ set: (c.set as { field: string; value: string }[]).map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} className={`${small} min-w-48`}>
                <option value="">— choose —</option>
                {(options.fields[SETTABLE_SOURCE[row.field]] ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
                {removedOptions([row.value], options.fields[SETTABLE_SOURCE[row.field]] ?? [])}
              </select>
              <button type="button" onClick={() => set({ set: (c.set as unknown[]).filter((_, j) => j !== i) })} className="px-2 text-slate-500 hover:bg-slate-100" aria-label="Remove field">
                ✕
              </button>
            </div>
          ))}
          <button type="button" onClick={() => set({ set: [...(c.set as unknown[]), { field: "groupId", value: "" }] })} className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50">
            + Set another field
          </button>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Boolean(c.override)} onChange={(e) => set({ override: e.target.checked })} /> Overwrite values that are already filled in
          </label>
        </>
      ) : null}

      {kind === "TASK" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-slate-600">Task template</span>
            <select value={str("templateId")} onChange={(e) => set({ templateId: e.target.value })} className={input}>
              <option value="">— choose —</option>
              {options.taskTemplates.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
              {removedOptions([str("templateId")], options.taskTemplates)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-slate-600">Title (blank: from the template)</span>
            <input value={str("title")} onChange={(e) => set({ title: e.target.value })} className={input} />
          </label>
          <label className="block text-sm">
            <span className="text-slate-600">Group (blank: from the template)</span>
            <select value={str("groupId")} onChange={(e) => set({ groupId: e.target.value || null })} className={input}>
              <option value="">— from the template —</option>
              {options.fields.group.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
              {removedOptions([str("groupId")], options.fields.group)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-slate-600">Owner</span>
            <select value={str("ownerId")} onChange={(e) => set({ ownerId: e.target.value || null })} className={input}>
              <option value="">— nobody yet —</option>
              {options.fields.technician.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
              {removedOptions([str("ownerId")], options.fields.technician)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-slate-600">Due after (hours; blank: from the template)</span>
            <input type="number" min={0} value={c.dueInHours == null ? "" : String(c.dueInHours)} onChange={(e) => set({ dueInHours: e.target.value === "" ? null : Number(e.target.value) })} className={`${input} w-32`} />
          </label>
        </div>
      ) : null}

      {kind === "CHECKLIST" ? (
        <label className="block max-w-md text-sm">
          <span className="text-slate-600">Checklist</span>
          <select value={str("templateId")} onChange={(e) => set({ templateId: e.target.value })} className={input}>
            <option value="">— choose —</option>
            {options.checklistTemplates.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
            {removedOptions([str("templateId")], options.checklistTemplates)}
          </select>
        </label>
      ) : null}

      {kind === "APPROVAL" ? (
        <>
          <label className="block max-w-md text-sm">
            <span className="text-slate-600">Approvers (hold Ctrl to pick several)</span>
            <select multiple value={list("approverIds")} onChange={(e) => set({ approverIds: [...e.target.selectedOptions].map((o) => o.value) })} className={`${input} h-40`}>
              {options.users.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
              {removedOptions(list("approverIds"), options.users)}
            </select>
          </label>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="approval-rule" checked={c.rule === "everyone"} onChange={() => set({ rule: "everyone" })} /> Everyone must approve
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="approval-rule" checked={c.rule === "anyone"} onChange={() => set({ rule: "anyone" })} /> One approval is enough
            </label>
          </div>
        </>
      ) : null}

      {kind === "WEBHOOK" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <label className="block text-sm">
              <span className="text-slate-600">Method</span>
              <select value={str("method")} onChange={(e) => set({ method: e.target.value })} className={input}>
                {WEBHOOK_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-slate-600">URL</span>
              <input value={str("url")} onChange={(e) => set({ url: e.target.value })} placeholder="https://example.com/hook" className={input} />
            </label>
          </div>
          <Pairs
            label="Headers"
            rows={(c.headers as Pair[]) ?? []}
            onChange={(headers) => set({ headers })}
            hint="Values are kept sealed. A key kept in Setup > Global variables goes here as {{global.Group.Name}}."
          />
          <Pairs label="Parameters" rows={(c.params as Pair[]) ?? []} onChange={(params) => set({ params })} hint="Sent as the query string for GET and DELETE, as a JSON object otherwise. Values take placeholders such as {{request.ref}}." />
        </>
      ) : null}

      {kind === "TIMER" ? (
        <>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <span className="pb-1">Wait for</span>
            {(["days", "hours", "minutes"] as const).map((k) => (
              <label key={k} className="block">
                <span className="text-slate-600">{k}</span>
                <input type="number" min={0} value={String(c[k] ?? 0)} onChange={(e) => set({ [k]: Number(e.target.value || 0) })} className={`${input} w-24`} />
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Boolean(c.operationalHours)} onChange={(e) => set({ operationalHours: e.target.checked })} /> Count only operational hours
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Boolean(c.pauseAtStop)} onChange={(e) => set({ pauseAtStop: e.target.checked })} /> Pause while the request is in a status that stops the SLA timer
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Boolean(c.clearOnClose)} onChange={(e) => set({ clearOnClose: e.target.checked })} /> Clear the timer when the request is closed
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["onEnd", "onAbort"] as const).map((k) => (
              <label key={k} className="block text-sm">
                <span className="text-slate-600">{k === "onEnd" ? "When the timer ends, run" : "When the timer is aborted, run"}</span>
                <select multiple value={list(k)} onChange={(e) => set({ [k]: [...e.target.selectedOptions].map((o) => o.value) })} className={`${input} h-32`}>
                  {options.actions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                  {removedOptions(list(k), options.actions)}
                </select>
              </label>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
