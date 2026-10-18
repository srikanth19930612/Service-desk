"use client";

import { useState } from "react";
import { SETTABLE_FIELDS, type RuleAction, type SettableField } from "@/lib/requests/rules";

type Option = { value: string; label: string };

const SOURCE: Record<SettableField, string> = {
  groupId: "group",
  technicianId: "technician",
  priorityId: "priority",
  statusId: "status",
  categoryId: "category",
  subCategoryId: "subCategory",
  itemId: "item",
  levelId: "level",
  impactId: "impact",
  urgencyId: "urgency",
  requestTypeId: "requestType",
  siteId: "site",
};

/** Edits a business rule's action list; posts JSON in a hidden input named `name`. */
export function RuleActionsEditor({ name, initial, options }: { name: string; initial: RuleAction[]; options: Record<string, Option[]> }) {
  const [actions, setActions] = useState<RuleAction[]>(initial);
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
                {(options[SOURCE[a.field]] ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </>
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
      </div>
    </div>
  );
}
