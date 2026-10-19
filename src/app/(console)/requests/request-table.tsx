"use client";

import { ChevronLeft, ChevronRight, Eye, MessageSquare, Pencil, Plus, StickyNote } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, type ReactNode } from "react";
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
  /** The split view with this request in the preview pane. */
  quickViewHref: string;
};

export type Paging = { total: number; page: number; size: number; prevHref: string | null; nextHref: string | null; sizeHrefs: { size: number; href: string }[] };

type Option = { value: string; label: string };

/** Fields "Edit" can set on the selected requests, and where their choices come from. */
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

type Panel = "edit_field" | "assign" | "status" | "close" | null;

const tool = "inline-flex h-[30px] items-center gap-1 rounded border border-sd-input bg-white px-2.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const formId = "request-bulk-actions";
const control = "h-[30px] rounded border border-sd-input bg-white px-2 text-[13px]";

/**
 * The request list: a toolbar of actions on the selected rows (as the reference's), the
 * rows with quick links, and the page count on the right.
 */
export function RequestTable({
  rows,
  options,
  trash,
  askAcknowledgement = false,
  columns,
  paging,
  canCreate,
  filters,
}: {
  rows: RequestRow[];
  options: Record<"status" | "group" | "technician" | "priority" | "category" | "site" | "requestType" | "level" | "mode" | "impact" | "urgency" | "closureCode", Option[]>;
  trash: boolean;
  /** Closure rule: ask whether the requesters accepted the fixes when closing in bulk. */
  askAcknowledgement?: boolean;
  columns: { key: ColumnKey; label: string }[];
  paging: Paging;
  canCreate: boolean;
  /** The Filter button (server-rendered), shown first on the toolbar. */
  filters?: ReactNode;
}) {
  const router = useRouter();
  const show = new Set(columns.map((c) => c.key));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState<Panel>(null);
  const [field, setField] = useState<keyof typeof EDIT_FIELDS>("priorityId");
  const [state, action, pending] = useActionState(bulkAction, undefined);
  const all = rows.length > 0 && selected.size === rows.length;
  const none = selected.size === 0;
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const open = (p: Exclude<Panel, null>) => setPanel((x) => (x === p ? null : p));
  const confirmFirst = (text: string) => (e: React.MouseEvent) => {
    if (!window.confirm(text)) e.preventDefault();
  };
  const from = paging.total === 0 ? 0 : (paging.page - 1) * paging.size + 1;
  const to = Math.min(paging.total, paging.page * paging.size);

  return (
    <div>
      {/* The toolbar sits outside the bulk form so the Filter panel's own form can live in it;
          the submit buttons reach the bulk form through their form attribute. */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-sd-border px-4 py-2 md:px-6">
          {filters}
          {trash ? (
            <button type="submit" form={formId} name="op" value="restore" className={tool} disabled={none || pending}>
              Restore
            </button>
          ) : (
            <>
              {canCreate ? (
                <Link href="/requests/new" className="inline-flex h-[30px] items-center gap-1 rounded border border-indigo-600 bg-indigo-600 px-2.5 text-[12px] font-medium text-white hover:bg-indigo-700">
                  <Plus className="-ml-1 h-3.5 w-3.5" aria-hidden /> New request
                </Link>
              ) : null}
              <button type="button" onClick={() => open("edit_field")} className={tool} disabled={none} aria-expanded={panel === "edit_field"}>
                Edit
              </button>
              <button type="submit" form={formId} name="op" value="pickup" className={tool} disabled={none || pending}>
                Pick up
              </button>
              <button type="button" onClick={() => open("assign")} className={tool} disabled={none} aria-expanded={panel === "assign"}>
                Assign
              </button>
              <button type="button" onClick={() => open("status")} className={tool} disabled={none} aria-expanded={panel === "status"}>
                Status
              </button>
              <button type="button" onClick={() => open("close")} className={tool} disabled={none} aria-expanded={panel === "close"}>
                Close
              </button>
              <button type="submit" form={formId} name="op" value="merge" className={tool} disabled={selected.size < 2 || pending} onClick={confirmFirst("Merge the selected requests into the oldest one?")}>
                Merge
              </button>
              <button type="submit" form={formId} name="op" value="link" className={tool} disabled={selected.size < 2 || pending}>
                Link
              </button>
              <button type="submit" form={formId} name="op" value="trash" className={tool} disabled={none || pending} onClick={confirmFirst("Move the selected requests to the trash?")}>
                Delete
              </button>
            </>
          )}
          <span className="ml-1 text-[12px] text-sd-muted">{selected.size} selected</span>
          <div className="ml-auto flex items-center gap-1 text-[12px] text-sd-muted">
            <span className="tabular-nums">
              {from} - {to} of {paging.total}
            </span>
            {paging.prevHref ? (
              <Link href={paging.prevHref} aria-label="Previous page" className="rounded p-1 hover:bg-slate-100">
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </Link>
            ) : (
              <span className="p-1 text-slate-300">
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </span>
            )}
            {paging.nextHref ? (
              <Link href={paging.nextHref} aria-label="Next page" className="rounded p-1 hover:bg-slate-100">
                <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            ) : (
              <span className="p-1 text-slate-300">
                <ChevronRight className="h-4 w-4" aria-hidden />
              </span>
            )}
            <select aria-label="Rows per page" value={paging.size} onChange={(e) => router.push(paging.sizeHrefs.find((s) => s.size === Number(e.target.value))?.href ?? "/requests")} className="h-7 rounded border border-sd-input bg-white px-1 text-[12px]">
              {paging.sizeHrefs.map((s) => (
                <option key={s.size} value={s.size}>
                  {s.size}
                </option>
              ))}
            </select>
          </div>
        </div>

      <form id={formId} action={action}>
        {[...selected].map((id) => (
          <input key={id} type="hidden" name="ids" value={id} />
        ))}
        {panel ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-sd-border bg-sd-canvas px-4 py-2.5 text-[13px] md:px-6">
            <input type="hidden" name="op" value={panel === "assign" ? "assign" : panel} />
            {panel === "edit_field" ? (
              <>
                <span>Set</span>
                <select name="field" value={field} onChange={(e) => setField(e.target.value as keyof typeof EDIT_FIELDS)} aria-label="Field" className={control}>
                  {Object.entries(EDIT_FIELDS).map(([k, f]) => (
                    <option key={k} value={k}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <span>to</span>
                <select name="value" key={field} aria-label="Value" className={`${control} min-w-44`} defaultValue="">
                  <option value="" disabled>
                    — choose —
                  </option>
                  <option value="none">— Clear —</option>
                  {(options[EDIT_FIELDS[field].source] as Option[]).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            {panel === "assign" ? (
              <>
                <label className="flex items-center gap-1">
                  Technician
                  <select name="technicianId" aria-label="Technician to assign" className={`${control} min-w-40`} defaultValue="">
                    <option value="">— keep —</option>
                    <option value="none">— Unassign —</option>
                    {options.technician.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1">
                  Group
                  <select name="groupId" aria-label="Group to assign" className={`${control} min-w-40`} defaultValue="">
                    <option value="">— keep —</option>
                    <option value="none">— No group —</option>
                    {options.group.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}
            {panel === "status" ? (
              <select name="value" aria-label="Value" className={`${control} min-w-44`} defaultValue="">
                <option value="" disabled>
                  — choose a status —
                </option>
                {options.status.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : null}
            {panel === "close" ? (
              <>
                <select name="closureCodeId" aria-label="Closure code" className={control} defaultValue="">
                  <option value="">— Closure code —</option>
                  {options.closureCode.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <input name="comments" aria-label="Closure comments" placeholder="Closure comments" className={`${control} min-w-64`} />
                {askAcknowledgement ? (
                  <label className="flex items-center gap-1 text-[12px] text-slate-700">
                    <input type="checkbox" name="acknowledged" /> The requesters accepted the fixes
                  </label>
                ) : null}
              </>
            ) : null}
            <Button type="submit" disabled={pending || none}>
              {pending ? "Working…" : "Apply to selected"}
            </Button>
            <button type="button" onClick={() => setPanel(null)} className="text-sd-muted hover:underline">
              Cancel
            </button>
          </div>
        ) : null}
        {state?.error ? <p className="border-b border-sd-border px-4 py-2 text-[13px] text-red-600 md:px-6">{state.error}</p> : null}
        {state?.ok ? <p className="border-b border-sd-border px-4 py-2 text-[13px] text-green-700 md:px-6">{state.message}</p> : null}
      </form>

      <div className="overflow-x-auto">
        <table className="min-w-full text-[13px]">
          <thead className="border-b border-sd-border bg-sd-canvas text-left text-xs font-semibold text-sd-muted">
            <tr>
              <th className="w-9 px-3">
                <input type="checkbox" aria-label="Select all" checked={all} onChange={() => setSelected(all ? new Set() : new Set(rows.map((r) => r.id)))} />
              </th>
              <th className="w-24 px-1" aria-label="Quick actions" />
              <th className="h-[39px] px-3">ID</th>
              <th className="px-3">Subject</th>
              {columns.map((c) => (
                <th key={c.key} className="px-3">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-sd-border">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4 + columns.length} className="px-4 py-10 text-center text-sd-muted">
                  No requests match.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className={selected.has(r.id) ? "bg-indigo-50/60" : "hover:bg-sd-canvas"}>
                  {/* A stripe in the priority's colour; the title says it in words. */}
                  <td className="px-3 py-3" style={r.priority?.color ? { boxShadow: `inset 3px 0 0 ${r.priority.color}` } : undefined} title={r.priority ? `Priority: ${r.priority.name}` : undefined}>
                    <input type="checkbox" aria-label={`Select ${r.ref}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                  </td>
                  <td className="px-1 py-3 whitespace-nowrap text-slate-400">
                    <Link href={`/requests/${r.number}/edit`} aria-label={`Edit ${r.ref}`} title="Edit" className="inline-block rounded p-0.5 hover:bg-slate-100 hover:text-indigo-700">
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                    <Link href={`/requests/${r.number}`} aria-label={`Conversations of ${r.ref}`} title="Reply" className="inline-block rounded p-0.5 hover:bg-slate-100 hover:text-indigo-700">
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                    <Link href={`/requests/${r.number}#composer`} aria-label={`Add a note to ${r.ref}`} title="Add note" className="inline-block rounded p-0.5 hover:bg-slate-100 hover:text-indigo-700">
                      <StickyNote className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                    {trash ? null : (
                      <Link href={r.quickViewHref} aria-label={`Quick view of ${r.ref}`} title="Quick view" className="inline-block rounded p-0.5 hover:bg-slate-100 hover:text-indigo-700">
                        <Eye className="h-3.5 w-3.5" aria-hidden />
                      </Link>
                    )}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap text-slate-500">{r.ref}</td>
                  <td className="max-w-md px-3 py-3">
                    <Link href={`/requests/${r.number}`} className="font-medium text-slate-800 hover:text-indigo-700 hover:underline">
                      {r.subject}
                    </Link>
                  </td>
                  {show.has("requester") ? <td className="px-3 py-3 whitespace-nowrap">{r.requester}</td> : null}
                  {show.has("technician") ? <td className="px-3 py-3 whitespace-nowrap">{r.technician ?? <span className="text-slate-400">Unassigned</span>}</td> : null}
                  {show.has("group") ? <td className="px-3 py-3 whitespace-nowrap">{r.group ?? "—"}</td> : null}
                  {show.has("status") ? (
                    <td className="px-3 py-3 whitespace-nowrap">
                      <Badge color={r.status.color}>{r.status.name}</Badge>
                    </td>
                  ) : null}
                  {show.has("priority") ? <td className="px-3 py-3 whitespace-nowrap">{r.priority ? <Badge color={r.priority.color}>{r.priority.name}</Badge> : "—"}</td> : null}
                  {show.has("dueBy") ? (
                    <td className="px-3 py-3 whitespace-nowrap">
                      {r.dueBy ?? "—"}
                      {r.overdue ? <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">Overdue</span> : null}
                      {r.paused ? <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">Paused</span> : null}
                    </td>
                  ) : null}
                  {show.has("created") ? <td className="px-3 py-3 whitespace-nowrap text-slate-500">{r.created}</td> : null}
                  {show.has("category") ? <td className="px-3 py-3">{r.category ?? "—"}</td> : null}
                  {show.has("site") ? <td className="px-3 py-3">{r.site ?? "—"}</td> : null}
                  {show.has("lastActivity") ? <td className="px-3 py-3 whitespace-nowrap text-slate-500">{r.lastActivity}</td> : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
