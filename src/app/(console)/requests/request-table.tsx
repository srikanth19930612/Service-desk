"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Badge, Button } from "@/components/ui";
import type { ColumnKey } from "@/lib/requests/list-columns";
import { bulkAction } from "./actions";

export type RequestRow = {
  id: string;
  number: number;
  ref: string;
  subject: string;
  requester: string;
  technician: string | null;
  group: string | null;
  status: { name: string; color: string | null };
  priority: { name: string; color: string | null } | null;
  dueBy: string | null;
  overdue: boolean;
  paused: boolean;
  created: string;
  category: string | null;
  site: string | null;
  lastActivity: string;
};

type Option = { value: string; label: string };

/** Fields "Edit a field" can set, and where their choices come from. */
const EDIT_FIELDS = {
  priorityId: { label: "Priority", source: "priority" },
  categoryId: { label: "Category", source: "category" },
  siteId: { label: "Site", source: "site" },
  requestTypeId: { label: "Request type", source: "requestType" },
  levelId: { label: "Level", source: "level" },
  modeId: { label: "Mode", source: "mode" },
  impactId: { label: "Impact", source: "impact" },
  urgencyId: { label: "Urgency", source: "urgency" },
} as const;

export function RequestTable({
  rows,
  options,
  trash,
  columns,
}: {
  rows: RequestRow[];
  options: Record<"status" | "group" | "technician" | "priority" | "category" | "site" | "requestType" | "level" | "mode" | "impact" | "urgency" | "closureCode", Option[]>;
  trash: boolean;
  columns: { key: ColumnKey; label: string }[];
}) {
  const show = new Set(columns.map((c) => c.key));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [op, setOp] = useState(trash ? "restore" : "pickup");
  const [state, action, pending] = useActionState(bulkAction, undefined);
  const all = rows.length > 0 && selected.size === rows.length;
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const [field, setField] = useState<keyof typeof EDIT_FIELDS>("priorityId");
  const valueOptions =
    op === "assign_technician"
      ? [{ value: "none", label: "— Unassign —" }, ...options.technician]
      : op === "assign_group"
        ? [{ value: "none", label: "— No group —" }, ...options.group]
        : op === "status"
          ? options.status
          : op === "edit_field"
            ? [{ value: "none", label: "— Clear —" }, ...(options[EDIT_FIELDS[field].source] as { value: string; label: string }[])]
            : null;

  return (
    <div>
      <form action={action} className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {[...selected].map((id) => (
          <input key={id} type="hidden" name="ids" value={id} />
        ))}
        <span className="text-slate-500">{selected.size} selected</span>
        <select name="op" value={op} onChange={(e) => setOp(e.target.value)} aria-label="Bulk action" className="rounded-md border border-slate-300 px-2 py-1">
          {trash ? (
            <option value="restore">Restore</option>
          ) : (
            <>
              <option value="pickup">Pick up (assign to me)</option>
              <option value="assign_technician">Assign technician</option>
              <option value="assign_group">Assign group</option>
              <option value="status">Change status</option>
              <option value="edit_field">Edit a field</option>
              <option value="close">Close</option>
              <option value="merge">Merge into the oldest</option>
              <option value="link">Link to the oldest</option>
              <option value="trash">Move to trash</option>
            </>
          )}
        </select>
        {op === "edit_field" ? (
          <select name="field" value={field} onChange={(e) => setField(e.target.value as keyof typeof EDIT_FIELDS)} aria-label="Field" className="rounded-md border border-slate-300 px-2 py-1">
            {Object.entries(EDIT_FIELDS).map(([k, f]) => (
              <option key={k} value={k}>
                {f.label}
              </option>
            ))}
          </select>
        ) : null}
        {op === "close" ? (
          <>
            <select name="closureCodeId" aria-label="Closure code" className="rounded-md border border-slate-300 px-2 py-1" defaultValue="">
              <option value="">— Closure code —</option>
              {options.closureCode.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <input name="comments" aria-label="Closure comments" placeholder="Closure comments" className="rounded-md border border-slate-300 px-2 py-1" />
          </>
        ) : null}
        {valueOptions ? (
          <select name="value" key={op === "edit_field" ? `${op}-${field}` : op} aria-label="Value" className="rounded-md border border-slate-300 px-2 py-1" defaultValue="">
            <option value="" disabled>
              — choose —
            </option>
            {valueOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : null}
        <Button type="submit" variant="secondary" disabled={pending || selected.size === 0}>
          {pending ? "Working…" : "Apply to selected"}
        </Button>
        {state?.error ? <span className="text-red-600">{state.error}</span> : null}
        {state?.ok ? <span className="text-green-700">{state.message}</span> : null}
      </form>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-8 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={all}
                  onChange={() => setSelected(all ? new Set() : new Set(rows.map((r) => r.id)))}
                />
              </th>
              <th className="px-3 py-2.5">ID</th>
              <th className="px-3 py-2.5">Subject</th>
              {columns.map((c) => (
                <th key={c.key} className="px-3 py-2.5">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3 + columns.length} className="px-4 py-10 text-center text-slate-500">
                  No requests match.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className={selected.has(r.id) ? "bg-indigo-50/50" : "hover:bg-slate-50"}>
                  {/* A stripe in the priority's colour; the title says it in words. */}
                  <td
                    className="px-3 py-2"
                    style={r.priority?.color ? { boxShadow: `inset 3px 0 0 ${r.priority.color}` } : undefined}
                    title={r.priority ? `Priority: ${r.priority.name}` : undefined}
                  >
                    <input type="checkbox" aria-label={`Select ${r.ref}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-500">{r.ref}</td>
                  <td className="max-w-md px-3 py-2">
                    <Link href={`/requests/${r.number}`} className="font-medium text-indigo-700 hover:underline">
                      {r.subject}
                    </Link>
                  </td>
                  {show.has("requester") ? <td className="px-3 py-2">{r.requester}</td> : null}
                  {show.has("technician") ? <td className="px-3 py-2">{r.technician ?? <span className="text-slate-400">Unassigned</span>}</td> : null}
                  {show.has("group") ? <td className="px-3 py-2">{r.group ?? "—"}</td> : null}
                  {show.has("status") ? (
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Badge color={r.status.color}>{r.status.name}</Badge>
                    </td>
                  ) : null}
                  {show.has("priority") ? <td className="px-3 py-2 whitespace-nowrap">{r.priority ? <Badge color={r.priority.color}>{r.priority.name}</Badge> : "—"}</td> : null}
                  {show.has("dueBy") ? (
                    <td className="px-3 py-2 whitespace-nowrap">
                      {r.dueBy ?? "—"}
                      {r.overdue ? <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">Overdue</span> : null}
                      {r.paused ? <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">Paused</span> : null}
                    </td>
                  ) : null}
                  {show.has("created") ? <td className="px-3 py-2 whitespace-nowrap text-slate-500">{r.created}</td> : null}
                  {show.has("category") ? <td className="px-3 py-2">{r.category ?? "—"}</td> : null}
                  {show.has("site") ? <td className="px-3 py-2">{r.site ?? "—"}</td> : null}
                  {show.has("lastActivity") ? <td className="px-3 py-2 whitespace-nowrap text-slate-500">{r.lastActivity}</td> : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
