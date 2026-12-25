"use client";

import { AlarmClock, ChevronDown, Eye, Mail, Pause, Pencil, Search, Shield, StickyNote, Timer } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { PersonAvatar } from "@/components/avatar";
import { ListToolbar, ModuleIcon, SortHead } from "@/components/screens";
import { blankCell, cardTable } from "@/components/card-table";
import { Badge, Button, compactRows, cx, EmptyNote, listToolButton, pillStyle, rowIconLink } from "@/components/ui";
import type { ColumnKey } from "@/lib/requests/list-columns";
import type { RequestFieldSortKey, RequestSortKey } from "@/lib/requests/sort";
import { colourApplies, colourStyle, type RowColourPrefs } from "@/lib/row-colours";
import type { FormState } from "@/lib/form";
import { bulkAction } from "./actions";
import { RequestExportMenu } from "./export-menu";

export type RequestRow = {
  id: string;
  number: number;
  ref: string;
  kind: "INCIDENT" | "SERVICE_REQUEST";
  subject: string;
  requester: string;
  requesterVip: boolean;
  technician: string | null;
  technicianOnline: boolean;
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
  /** Assigned to the viewer, with activity since they last opened it: shown in bold. */
  unread?: boolean;
  /** The split view with this request in the preview pane. */
  quickViewHref: string;
  /** Phase 216: the chosen additional fields' values as shown, by column key (`cf.<key>`). */
  fields?: Record<string, string>;
  /** Phase 229: the other columns shown, as text by column key (null: none). */
  cells?: Partial<Record<string, string | null>>;
  /** Phase 230: the tasks done of all (none without tasks), when the Tasks column shows. */
  progress?: { done: number; total: number; percent: number } | null;
  /** Phase 230: how many are working on it and who, worded for the viewer; none when no timer runs. */
  working?: { count: number; text: string } | null;
  /** Phase 231: the row's colour (the person's row colours), or none. */
  colour?: string | null;
};

/** The columns drawn with their own markup; the others shown are text from `cells`. */
const DRAWN = new Set<string>(["requester", "technician", "group", "status", "priority", "dueBy", "created", "category", "site", "lastActivity", "tasks", "worklogTimer"]);
/** Text columns kept on one line: times, amounts and references. */
const NO_WRAP = new Set<string>(["responseDue", "responded", "resolved", "completed", "project", "totalCost", "linkedTo"]);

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
/** "Status" is offered first in the Edit panel; it runs the bulk status change instead of a field edit. */
type EditField = keyof typeof EDIT_FIELDS | "statusId";

type Panel = "edit_field" | "assign" | "close" | "link" | null;

const formId = "request-bulk-actions";
const control = "h-8 rounded-md border border-sd-input bg-white px-2 text-[0.8125rem]";
// Phase 425: a little less padding below 1440 px wide, so the standard columns fit a laptop.
const th = "h-10 whitespace-nowrap px-2 min-[1440px]:px-2.5 font-semibold";
const td = "px-2 min-[1440px]:px-2.5 py-2.5 align-middle";
// Phase 425: a column the person did not choose themself makes way below 1600 px wide (Phase 436; 1440 before), so the list does not scroll sideways. On a phone the row is a card and shows it again.
const NARROW = "sm:max-[1599px]:hidden";
// Names and the due time stay on one line from 1440 px wide; narrower, they may take two so the list still fits.
const ONE_LINE = "min-[1440px]:whitespace-nowrap";
// A tick box with a 24 px target that takes no more room than the box did.
const tickTarget = "-mx-1.5 -my-0.5 inline-flex h-6 w-6 items-center justify-center";
const NEED_ONE = "Select at least one request.";
const NEED_TWO = "Select at least two requests.";

/** Phase 393: marks a cell with nothing in it, which a card on a phone leaves out. */
const blank = (v: ReactNode) => (blankCell(v) ? "" : undefined);

/** The arrow of a sortable head: down for descending, up for ascending, none when another column sorts. */
const arrowFor = (sort: { current: RequestSortKey | RequestFieldSortKey | null; dir: "asc" | "desc" }, key: RequestSortKey) => (sort.current === key ? (sort.dir === "desc" ? "down" : "up") : null);

/**
 * The request list: a toolbar of actions on the selected rows (as the reference's), the
 * rows with quick links, and the page range and icon tools on the right. The server page
 * builds the Columns menu, the search, the New button, the paging and the icon tools.
 */
export function RequestTable({
  rows,
  options,
  trash,
  askAcknowledgement = false,
  columns,
  narrowHide,
  columnsMenu,
  search,
  newButton,
  paging,
  tools,
  sort,
  columnSearch,
  compact = false,
  colours,
  exportQuery,
}: {
  /** Phase 233: the current view's list query, for the Data export menu (which offers the ticked rows too). */
  exportQuery?: string;
  /** Phase 231: the person's row colours (the columns they go on and the opacity). */
  colours?: RowColourPrefs;
  rows: RequestRow[];
  options: Record<"status" | "group" | "technician" | "priority" | "category" | "site" | "requestType" | "level" | "mode" | "impact" | "urgency" | "closureCode", Option[]>;
  trash: boolean;
  /** Closure rule: ask whether the requesters accepted the fixes when closing in bulk. */
  askAcknowledgement?: boolean;
  columns: { key: ColumnKey; label: string }[];
  /** Columns left out between 640 and 1439 px wide: the least important of the standard set, never ones the person chose. */
  narrowHide?: ColumnKey[];
  /** The column chooser, first on the toolbar. */
  columnsMenu?: ReactNode;
  /** The toolbar search. */
  search?: ReactNode;
  /** The New request split button (left out in the trash and for people who cannot create). */
  newButton?: ReactNode;
  /** "1 - 25 of 120" with the arrows. */
  paging?: ReactNode;
  /** Icon tools after the paging (export, rows per page). */
  tools?: ReactNode;
  /** The current sort and where each sortable head leads. */
  sort: { current: RequestSortKey | RequestFieldSortKey | null; dir: "asc" | "desc"; number: string; due: string; created: string };
  /**
   * Search in columns: the query parameter of each searchable column ("id" and "subject"
   * included), the values in use, hidden fields carrying the rest of the list's query, and
   * the address without any column search.
   */
  columnSearch?: { params: Record<string, string>; values: Record<string, string>; hidden: ReactNode; clearHref: string };
  /** Phase 214: Compact rows (the person's Display density). */
  compact?: boolean;
}) {
  const show = new Set(columns.map((c) => c.key));
  /** Phase 231: a cell's style: the row's colour where it applies (Applies to; none picked: every column). */
  const paint = (r: RequestRow, key: string) => (r.colour && colours && colourApplies(colours, key) ? colourStyle(r.colour, colours.opacity) : undefined);
  const searchingNow = Boolean(columnSearch && Object.keys(columnSearch.values).length);
  const [searching, setSearching] = useState(searchingNow);
  const searchBox = (key: string, label: string) =>
    columnSearch?.params[key] ? (
      <input
        form="column-search"
        name={columnSearch.params[key]}
        defaultValue={columnSearch.values[key] ?? ""}
        aria-label={`Search ${label}`}
        maxLength={100}
        className="h-7 w-full min-w-16 rounded border border-sd-input bg-white px-1.5 text-[0.8667rem] font-normal text-sd-text"
      />
    ) : null;
  const narrow = (key: string) => (narrowHide?.includes(key as ColumnKey) ? NARROW : undefined);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState<Panel>(null);
  const [field, setField] = useState<EditField>("priorityId");
  // A note shown in the message line instead of submitting (nothing or too little selected).
  const [hint, setHint] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (before: FormState, formData: FormData) => {
    const r = await bulkAction(before, formData);
    // Emptied once it is done, so a resolution is never given to the next requests by accident.
    if (r?.ok) form.current?.reset();
    return r;
  }, undefined);
  /** Phase 440: closing is often refused at first (a rule asks for more), and must keep what was typed; as the form's `action` it would be emptied. */
  const submit = (e: FormEvent<HTMLFormElement>) => {
    if (panel !== "close") return;
    e.preventDefault();
    const formData = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(formData));
  };
  const all = rows.length > 0 && selected.size === rows.length;
  const select = (next: Set<string>) => {
    setSelected(next);
    setHint(null);
  };
  const toggle = (id: string) => {
    const n = new Set(selected);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    select(n);
  };
  const open = (p: Exclude<Panel, null>) => {
    if (selected.size === 0) {
      setHint(NEED_ONE);
      return;
    }
    setHint(null);
    setPanel((x) => (x === p ? null : p));
  };
  /** Stops a submit with too few rows ticked (or a declined question) and says why. */
  const guard = (min: 1 | 2, question?: string) => (e: MouseEvent) => {
    if (selected.size < min) {
      e.preventDefault();
      setHint(min === 2 ? NEED_TWO : NEED_ONE);
      return;
    }
    setHint(null);
    if (question && !window.confirm(question)) e.preventDefault();
  };
  const status = field === "statusId";
  const valueOptions = status ? options.status : (options[EDIT_FIELDS[field].source] as Option[]);

  return (
    <div>
      {/* The toolbar sits outside the bulk form, so the column chooser and the search keep their
          own forms; the submit buttons reach the bulk form through their form attribute. */}
      <ListToolbar
        paging={paging}
        tools={
          <>
            {exportQuery !== undefined ? <RequestExportMenu viewQuery={exportQuery} selected={[...selected]} /> : null}
            {tools}
          </>
        }
      >
        {columnsMenu}
        {search}
        {trash ? (
          <button type="submit" form={formId} name="op" value="restore" className={listToolButton} disabled={pending} onClick={guard(1)}>
            Restore
          </button>
        ) : (
          <>
            {newButton}
            <button type="button" onClick={() => open("edit_field")} className={listToolButton} aria-expanded={panel === "edit_field"}>
              Edit
            </button>
            <button type="submit" form={formId} name="op" value="pickup" className={listToolButton} disabled={pending} onClick={guard(1)}>
              Pick up
            </button>
            <button type="button" onClick={() => open("close")} className={listToolButton} aria-expanded={panel === "close"}>
              Close
            </button>
            <button type="submit" form={formId} name="op" value="merge" className={listToolButton} disabled={pending} onClick={guard(2, "Merge the selected requests into the oldest one?")}>
              Merge
            </button>
            <button type="button" onClick={() => open("link")} className={listToolButton} aria-expanded={panel === "link"}>
              Link
            </button>
            <button type="button" onClick={() => open("assign")} className={listToolButton} aria-expanded={panel === "assign"}>
              Assign
              <ChevronDown className="h-3 w-3" aria-hidden />
            </button>
            <button type="submit" form={formId} name="op" value="trash" className={listToolButton} disabled={pending} onClick={guard(1, "Move the selected requests to the trash?")}>
              Delete
            </button>
          </>
        )}
        {selected.size > 0 ? <span className="ml-1 text-[0.8rem] text-sd-muted">{selected.size} selected</span> : null}
      </ListToolbar>

      <form ref={form} id={formId} action={action} onSubmit={submit}>
        {[...selected].map((id) => (
          <input key={id} type="hidden" name="ids" value={id} />
        ))}
        {panel ? (
          <div className="flex flex-wrap items-center gap-2 border-y border-sd-border bg-sd-canvas px-4 py-2.5 text-[0.8667rem] md:px-6">
            <input type="hidden" name="op" value={panel === "edit_field" ? (status ? "status" : "edit_field") : panel} />
            {panel === "edit_field" ? (
              <>
                <span>Set</span>
                {/* The status goes as the value of the "status" action, so the field is not sent with it. */}
                <select name={status ? undefined : "field"} value={field} onChange={(e) => setField(e.target.value as EditField)} aria-label="Field" className={control}>
                  <option value="statusId">Status</option>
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
                  {status ? null : <option value="none">— Clear —</option>}
                  {valueOptions.map((o) => (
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
                <input name="resolution" maxLength={20000} aria-label="Resolution (for requests that have none yet)" placeholder="Resolution, where there is none yet" className={`${control} min-w-72`} />
                <input name="comments" maxLength={5000} aria-label="Closure comments" placeholder="Closure comments" className={`${control} min-w-64`} />
                {askAcknowledgement ? (
                  <label className="flex items-center gap-1 text-[0.8rem] text-slate-700">
                    <input type="checkbox" name="acknowledged" /> The requesters accepted the fixes
                  </label>
                ) : null}
              </>
            ) : null}
            {panel === "link" ? (
              <>
                <span className="text-[0.8rem] text-slate-700">The oldest request stays the parent; the others are linked to it.</span>
                <input name="comments" aria-label="Link comments" placeholder="Comments (optional)" maxLength={1000} className={`${control} min-w-64`} />
              </>
            ) : null}
            <Button type="submit" disabled={pending} onClick={guard(panel === "link" ? 2 : 1)}>
              {pending ? "Working…" : "Apply to selected"}
            </Button>
            <button type="button" onClick={() => setPanel(null)} className="min-h-6 px-1 text-sd-muted hover:underline">
              Cancel
            </button>
          </div>
        ) : null}
        {hint ? (
          <p role="alert" className="px-4 py-2 text-[0.8667rem] text-red-600 md:px-6">
            {hint}
          </p>
        ) : state?.error ? (
          <p role="alert" className="px-4 py-2 text-[0.8667rem] text-red-600 md:px-6">
            {state.error}
          </p>
        ) : state?.ok ? (
          <p role="status" className="px-4 py-2 text-[0.8667rem] text-green-700 md:px-6">
            {state.message}
          </p>
        ) : null}
      </form>

      <div className="overflow-x-auto">
        {columnSearch ? (
          <form id="column-search" action="/requests" className="hidden">
            {columnSearch.hidden}
          </form>
        ) : null}
        {/* Phase 393: on a phone each row is a card (.sd-cards). */}
        <table data-density={compact ? "compact" : undefined} {...cardTable(["", "", "ID", "Subject", ...columns.map((c) => c.label)])} className={cx("sd-cards min-w-full text-[0.8667rem] text-sd-text", compact && compactRows)}>
          <thead className="border-y border-sd-border bg-sd-canvas text-left text-xs font-semibold text-sd-muted">
            <tr>
              <th className={cx(th, "w-9")}>
                <label className={tickTarget}>
                  <input type="checkbox" aria-label="Select all" checked={all} onChange={() => select(all ? new Set() : new Set(rows.map((r) => r.id)))} />
                </label>
              </th>
              <th className={cx(th, "w-32")}>
                <span className="sr-only">Quick actions</span>
                {columnSearch ? (
                  <button
                    type="button"
                    onClick={() => setSearching(!searching)}
                    aria-pressed={searching}
                    aria-label="Search in columns"
                    title="Search in columns"
                    className={cx("-my-1 rounded p-1 hover:bg-slate-200", searching || searchingNow ? "text-indigo-700" : "text-sd-muted")}
                  >
                    <Search className="h-4 w-4" aria-hidden />
                  </button>
                ) : null}
              </th>
              <th className={th}>
                <SortHead label="ID" href={sort.number} arrow={arrowFor(sort, "id")} />
              </th>
              <th className={th}>Subject</th>
              {columns.map((c) => (
                <th key={c.key} className={cx(th, narrow(c.key))}>
                  {c.key === "dueBy" ? (
                    <SortHead label={c.label} href={sort.due} arrow={arrowFor(sort, "dueBy")} />
                  ) : c.key === "created" ? (
                    // No column picked is the list's own order: newest first.
                    <SortHead label={c.label} href={sort.created} arrow={sort.current === null ? "down" : arrowFor(sort, "created")} />
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
            {columnSearch && searching ? (
              <tr data-column-search>
                <th className={th} />
                <th className={th}>
                  <div className="flex items-center gap-2">
                    <button form="column-search" className="h-7 rounded bg-indigo-600 px-3 text-[0.8rem] font-medium text-white hover:bg-indigo-700">
                      Go
                    </button>
                    {searchingNow ? (
                      <Link href={columnSearch.clearHref} className="inline-flex min-h-6 items-center text-[0.8rem] font-normal text-sd-muted hover:underline">
                        Clear
                      </Link>
                    ) : null}
                  </div>
                </th>
                <th className={th}>{searchBox("id", "ID")}</th>
                <th className={th}>{searchBox("subject", "Subject")}</th>
                {columns.map((c) => (
                  <th key={c.key} className={cx(th, narrow(c.key))}>
                    {searchBox(c.key, c.label)}
                  </th>
                ))}
              </tr>
            ) : null}
          </thead>
          <tbody className="divide-y divide-sd-border">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4 + columns.length} className="px-4 py-10 text-center text-sd-muted">
                  <EmptyNote>No requests match.</EmptyNote>
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} data-row={trash ? undefined : r.number} data-colour={r.colour ?? undefined} className={cx("transition-colors", trash ? null : "sm:cursor-pointer", selected.has(r.id) ? "bg-indigo-50/60" : "hover:bg-slate-50")}>
                  <td className={td} style={paint(r, "select")}>
                    <label className={tickTarget}>
                      <input type="checkbox" aria-label={`Select ${r.ref}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                    </label>
                  </td>
                  <td className={cx(td, "whitespace-nowrap")} style={paint(r, "actions")}>
                    <div className="-my-0.5 flex items-center">
                      <Link href={`/requests/${r.number}/edit`} aria-label={`Edit ${r.ref}`} title="Edit" className={rowIconLink}>
                        <Pencil className="h-4 w-4" aria-hidden />
                      </Link>
                      <Link href={`/requests/${r.number}?compose=reply#composer`} aria-label={`Reply to ${r.ref}`} title="Reply" className={rowIconLink}>
                        <Mail className="h-4 w-4" aria-hidden />
                      </Link>
                      <Link href={`/requests/${r.number}?compose=note#composer`} aria-label={`Add a note to ${r.ref}`} title="Add note" className={rowIconLink}>
                        <StickyNote className="h-4 w-4" aria-hidden />
                      </Link>
                      {trash ? null : (
                        <Link href={r.quickViewHref} data-peek={trash ? undefined : r.number} aria-label={`Quick view of ${r.ref}`} title="Quick view" className={rowIconLink}>
                          <Eye className="h-4 w-4" aria-hidden />
                        </Link>
                      )}
                    </div>
                  </td>
                  <td className={cx(td, "whitespace-nowrap font-mono text-[0.75rem] text-sd-ref max-sm:ml-auto")} style={paint(r, "ref")}>{r.ref}</td>
                  <td className={cx(td, "min-w-[12rem] max-w-md")} style={paint(r, "title")}>
                    <div className="flex items-start gap-2">
                      {/* Outside the link, so the link's name stays the subject. */}
                      <span className="mt-px flex shrink-0">
                        <ModuleIcon module={r.kind === "INCIDENT" ? "incident" : "service"} />
                      </span>
                      {r.unread ? <span className="sr-only">Unread: </span> : null}
                      {r.unread ? <span aria-hidden className="mt-[0.45rem] h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-600" /> : null}
                      <Link href={`/requests/${r.number}`} className={cx("text-sd-title hover:text-indigo-700 hover:underline hover:underline-offset-2", r.unread ? "font-semibold" : "font-normal")}>
                        {r.subject}
                      </Link>
                    </div>
                  </td>
                  {show.has("requester") ? (
                    <td className={cx(td, ONE_LINE)} style={paint(r, "requester")}>
                      <span className="inline-flex items-center gap-1.5">
                        {r.requesterVip ? (
                          <span role="img" aria-label="VIP" title="VIP" className="inline-flex">
                            <Shield className="h-3.5 w-3.5 fill-violet-600 text-violet-600" aria-hidden />
                          </span>
                        ) : (
                          <span className="inline-flex sm:max-xl:hidden"><PersonAvatar name={r.requester} /></span>
                        )}
                        {r.requester}
                      </span>
                    </td>
                  ) : null}
                  {show.has("technician") ? (
                    <td className={cx(td, ONE_LINE)} style={paint(r, "technician")}>
                      {r.technician ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="relative inline-flex">
                            <PersonAvatar name={r.technician} className="h-6 w-6 sm:max-xl:hidden" />
                            <span aria-hidden title={r.technicianOnline ? "Online" : "Offline"} className={cx("absolute -bottom-px -right-px h-2 w-2 rounded-full ring-2 ring-white sm:max-xl:static sm:max-xl:self-center", r.technicianOnline ? "bg-sd-ok" : "bg-slate-300")} />
                          </span>
                          {r.technician}
                        </span>
                      ) : (
                        <span className="text-sd-text">Unassigned</span>
                      )}
                    </td>
                  ) : null}
                  {show.has("group") ? <td data-blank={blank(r.group)} className={cx(td, "whitespace-nowrap", narrow("group"))} style={paint(r, "group")}>{r.group ?? "—"}</td> : null}
                  {show.has("status") ? (
                    <td className={cx(td, "whitespace-nowrap")} style={paint(r, "status")}>
                      <span className="inline-flex items-center gap-1.5">
                        {r.overdue ? (
                          <span role="img" aria-label="Overdue" title="Overdue" className="inline-flex">
                            <AlarmClock className="h-3.5 w-3.5 text-red-600" aria-hidden />
                          </span>
                        ) : null}
                        {r.paused ? (
                          <span role="img" aria-label="SLA paused" title="SLA paused" className="inline-flex text-sd-muted">
                            <Pause className="h-3 w-3" aria-hidden />
                          </span>
                        ) : null}
                        <span className="inline-flex h-[1.375rem] items-center gap-1.5 rounded-sm px-2 text-xs font-medium" style={pillStyle(r.status.color ?? "#64748b")}>
                          <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: r.status.color ?? "#64748b" }} />
                          {r.status.name}
                        </span>
                      </span>
                    </td>
                  ) : null}
                  {show.has("priority") ? (
                    <td data-blank={r.priority ? undefined : ""} className={cx(td, "whitespace-nowrap")} style={paint(r, "priority")}>
                      {r.priority ? (
                        <Badge color={r.priority.color} shape="square">
                          {r.priority.name}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                  ) : null}
                  {show.has("dueBy") ? <td data-blank={blank(r.dueBy)} className={cx(td, ONE_LINE)} style={paint(r, "dueBy")}>{r.dueBy ?? "—"}</td> : null}
                  {show.has("created") ? <td className={cx(td, "whitespace-nowrap", narrow("created"))} style={paint(r, "created")}>{r.created}</td> : null}
                  {show.has("category") ? <td data-blank={blank(r.category)} className={td} style={paint(r, "category")}>{r.category ?? "—"}</td> : null}
                  {show.has("site") ? <td data-blank={blank(r.site)} className={td} style={paint(r, "site")}>{r.site ?? "—"}</td> : null}
                  {show.has("lastActivity") ? <td className={cx(td, "whitespace-nowrap")} style={paint(r, "lastActivity")}>{r.lastActivity}</td> : null}
                  {/* Phase 229: the reference's other columns, as text, after the first ten as in the heads. */}
                  {columns
                    .filter((c) => !c.key.startsWith("cf.") && !DRAWN.has(c.key))
                    .map((c) => (
                      <td key={c.key} data-blank={blank(r.cells?.[c.key])} className={cx(td, NO_WRAP.has(c.key) && "whitespace-nowrap")} style={paint(r, c.key)}>
                        {r.cells?.[c.key] ?? "—"}
                      </td>
                    ))}
                  {/* Phase 230: the tasks done, as a bar, and who is working on it. */}
                  {show.has("tasks") ? (
                    <td data-blank={r.progress ? undefined : ""} className={cx(td, "whitespace-nowrap")} style={paint(r, "tasks")}>
                      {r.progress ? (
                        <span className="inline-flex items-center gap-2 tabular-nums" title={`${r.progress.done} of ${r.progress.total} tasks completed`}>
                          <span className="w-9 text-right">{r.progress.percent}%</span>
                          <span aria-hidden className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-200">
                            <span className="block h-full rounded-full bg-sd-ok" style={{ width: `${r.progress.percent}%` }} />
                          </span>
                          <span>
                            {r.progress.done} / {r.progress.total}
                          </span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  ) : null}
                  {show.has("worklogTimer") ? (
                    <td data-blank={r.working ? undefined : ""} className={cx(td, "whitespace-nowrap")} style={paint(r, "worklogTimer")}>
                      {r.working ? (
                        <span role="img" aria-label={r.working.text} title={r.working.text} className="inline-flex items-center gap-1 text-green-700">
                          <Timer className="h-4 w-4" aria-hidden />
                          <span className="text-xs font-medium">{r.working.count}</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  ) : null}
                  {/* Phase 216: additional fields, after the list's own columns as in the heads. */}
                  {columns
                    .filter((c) => c.key.startsWith("cf."))
                    .map((c) => (
                      <td key={c.key} data-blank={blank(r.fields?.[c.key])} className={td} style={paint(r, c.key)}>
                        {r.fields?.[c.key] || "—"}
                      </td>
                    ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
