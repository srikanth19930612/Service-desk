import { CalendarDays, List, Rows3, Settings } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { ConfirmButton } from "@/components/action-form";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { RowColoursMenu } from "@/components/row-colours-menu";
import { SelectAll } from "@/components/select-all";
import { ListScreen, listToolButton, menuItem, ModuleIcon, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { Badge, Card, cx, Table, Td } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listColumnsFor } from "@/lib/list-columns-store";
import {
  colourValueOf,
  layoutOf,
  MAINTENANCE_MODULES,
  MAINTENANCE_STATES,
  maintenanceRef,
  maintenanceState,
  MODULE_KIND,
  moduleOf,
  prefixesOf,
  REQUEST_TYPES,
  requestTypeOf,
  SCHEDULE_TYPE,
  STATE_COLOUR,
  stateFilterOf,
  stateWhere,
} from "@/lib/maintenance/list";
import { scheduleWhereFor } from "@/lib/maintenance/scope";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";
import { colourApplies, colourColumnsOf, colourStyle, ROW_COLOUR_LISTS, rowColour } from "@/lib/row-colours";
import { rowColoursFor } from "@/lib/row-colours-store";
import { colourValuesFor } from "@/lib/row-colours-values";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { deleteMaintenancesAction, generateNowAction, saveMaintenanceAction, setMaintenanceActiveAction } from "./actions";
import { MaintenanceForm } from "./maintenance-form";
import { loadMaintenanceOptions } from "./options";

const PAGE_SIZE = 25;
const FORM = "maintenance-bulk";
const select = "h-[1.6667rem] rounded border border-sd-input bg-white px-1.5 text-[0.8rem] text-sd-text";

/** The reference's Maintenance list: one module at a time, filtered by state, site and request type. */
export default async function MaintenancePage({ searchParams }: PageProps<"/maintenance">) {
  const user = await requireUser();
  const scope = scheduleWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const canEdit = can(user, "maintenance", "edit");
  const adding = sp.new === "1" && canEdit;
  const page = pageNumber(sp.page);
  const mod = moduleOf(sp.module);
  const kind = MODULE_KIND[mod];
  const state = stateFilterOf(sp.state);
  const site = typeof sp.site === "string" && sp.site ? sp.site : "";
  const requestType = kind === "REQUEST" ? requestTypeOf(sp.type) : "both";
  const layout = layoutOf(sp.layout);
  // Phase 405: words in the name or subject, or the number ("RQM-2", "2"): the search's "Show all" links and the toolbar's box.
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const qNumber = trailingRecordNumber(q);
  const params = { module: mod, state, site, type: requestType, layout, q };
  const href = (over: Record<string, string | number>) =>
    `/maintenance?${new URLSearchParams(Object.entries({ ...params, ...over }).filter(([k, v]) => v !== "" && v !== "all" && v !== "both" && !(k === "layout" && v === "list")).map(([k, v]) => [k, String(v)]))}`;

  const where: Prisma.MaintenanceScheduleWhereInput = {
    AND: [
      scope,
      { kind },
      state === "all" ? {} : stateWhere(state),
      // A request schedule's site is the one it sets; otherwise its group's.
      site ? { OR: [{ requestFields: { path: ["siteId"], equals: site } }, { group: { siteId: site } }] } : {},
      requestType === "incident" ? { template: { kind: "INCIDENT" } } : requestType === "service" ? { OR: [{ templateId: null }, { template: { kind: "SERVICE_REQUEST" } }] } : {},
      q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { subject: { contains: q, mode: "insensitive" } }, ...(qNumber ? [{ number: qNumber }] : [])] } : {},
    ],
  };
  const named = { select: { name: true } };
  const [rows, total, sites] = await Promise.all([
    db.maintenanceSchedule.findMany({
      where,
      orderBy: [{ number: "desc" }],
      include: { requester: named, technician: named, group: named, priority: { select: { name: true, color: true } }, changeType: named, template: { select: { kind: true } } },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
    }),
    db.maintenanceSchedule.count({ where }),
    db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  // Phase 506: a role may see more schedules than it may change; only those get the tick box and the menu.
  const editScope = scheduleWhereFor(user, "edit");
  const mine = new Set(editScope && rows.length ? (await db.maintenanceSchedule.findMany({ where: { AND: [editScope, { id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id) : []);
  const list = `maintenance.${mod}` as const;
  const [columns, colours, colourValues, prefixes] = await Promise.all([listColumnsFor(user.id, list), rowColoursFor(user.id, list), colourValuesFor(list), getSetting("maintenance").then(prefixesOf)]);
  const template = layout === "template";
  const head = template
    ? [mod === "requests" ? "Subject" : "Title", "Schedule Type", "Next Schedule", mod === "requests" ? "Maintenance State" : "State"]
    : [...(mod === "requests" ? ["ID", "Subject"] : ["Maintenance ID", "Title"]), ...columns.map((c) => c.label)];
  const layoutLink = (on: boolean) => cxLink(on);

  return (
    <ListScreen
      selector={
        <ViewSelector
          title={`Maintenance · ${MAINTENANCE_MODULES[mod]}`}
          count={String(total)}
          label="Maintenance modules"
          views={Object.entries(MAINTENANCE_MODULES).map(([key, label]) => ({ key, label, href: `/maintenance?module=${key}${template ? "&layout=template" : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))}
          current={mod}
        />
      }
      right={
        <>
          <form method="get" aria-label="Maintenance filters" className="flex flex-wrap items-center gap-2 text-[0.8rem]">
            <input type="hidden" name="module" value={mod} />
            {template ? <input type="hidden" name="layout" value="template" /> : null}
            {q ? <input type="hidden" name="q" value={q} /> : null}
            <select name="state" aria-label="State" defaultValue={state} className={select}>
              <option value="all">All States</option>
              {Object.entries(MAINTENANCE_STATES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {kind === "REQUEST" ? (
              <select name="type" aria-label="Request type" defaultValue={requestType} className={select}>
                {Object.entries(REQUEST_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {k === "both" ? "Incident and service" : v}
                  </option>
                ))}
              </select>
            ) : null}
            <select name="site" aria-label="Site" defaultValue={site} className={select}>
              <option value="">All Sites</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button className={listToolButton}>Apply</button>
          </form>
          <nav aria-label="Layout" className="inline-flex h-[1.6667rem] items-stretch divide-x divide-sd-input rounded border border-sd-input bg-white">
            <Link href={href({ layout: "list", page: 1 })} aria-current={template ? undefined : "page"} title="List View" className={cx(layoutLink(!template), "rounded-l-[3px]")}>
              <List className="h-4 w-4" aria-hidden />
              <span className="sr-only">List View</span>
            </Link>
            <Link href={href({ layout: "template", page: 1 })} aria-current={template ? "page" : undefined} title="Template View" className={layoutLink(template)}>
              <Rows3 className="h-4 w-4" aria-hidden />
              <span className="sr-only">Template View</span>
            </Link>
            <Link href="/maintenance/calendar" title="Calendar" className="inline-flex w-[1.8rem] items-center justify-center rounded-r-[3px] text-slate-600 hover:bg-slate-50">
              <CalendarDays className="h-4 w-4" aria-hidden />
              <span className="sr-only">Calendar</span>
            </Link>
          </nav>
        </>
      }
      toolbar={
        adding ? null : (
          <>
            <ToolbarSearch label="Search maintenance" value={q} keep={{ module: mod, state: state === "all" ? "" : state, site, type: requestType === "both" ? "" : requestType, layout: template ? "template" : "" }} />
            {/* The Template View has the reference's fixed columns. */}
            {template ? null : <ListColumnsMenu list={list} shown={columns} />}
            {canEdit ? (
              <>
                <NewSplitButton href="/maintenance?new=1" label="New maintenance" />
                <button type="submit" form={FORM} name="op" value="delete" className={listToolButton}>
                  Delete
                </button>
              </>
            ) : null}
          </>
        )
      }
      paging={
        <span className="flex items-center gap-1">
          <Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => href({ page: n })} />
          {adding ? null : <RowColoursMenu list={list} prefs={colours} fields={ROW_COLOUR_LISTS[list]} values={colourValues} columns={colourColumnsOf(list)} />}
        </span>
      }
    >
      {adding ? (
        <Card className="m-4 p-5 md:m-6">
          <h2 className="mb-4 font-semibold">New maintenance</h2>
          <MaintenanceForm action={saveMaintenanceAction.bind(null, null)} options={await loadMaintenanceOptions(user)} values={{ kind }} requester={{ id: user.id, name: user.name, email: user.email }} submitLabel="Add schedule" />
        </Card>
      ) : null}
      {canEdit ? <BulkForm id={FORM} action={deleteMaintenancesAction} confirm={{ delete: "Delete the selected maintenance? The records it raised stay." }} /> : null}
      <Table flush head={[...(canEdit ? [<SelectAll key="all" name="ids" form={FORM} label="Select all maintenance" />, <span key="a" className="sr-only">Actions</span>] : []), ...head]} empty="No maintenance here.">
        {rows.map((m) => {
          const ref = maintenanceRef(m, prefixes);
          const st = maintenanceState(m);
          const stateCell = <Badge color={STATE_COLOUR[st]}>{MAINTENANCE_STATES[st]}</Badge>;
          const next = <span className="whitespace-nowrap">{m.nextRunAt && m.isActive ? formatDateTime(m.nextRunAt) : "—"}</span>;
          const title = (
            <span className="flex items-start gap-2">
              <ModuleIcon module={m.kind === "REQUEST" ? (m.template?.kind === "INCIDENT" ? "incident" : "service") : m.kind === "CHANGE" ? "change" : "task"} />
              <span>
                <Link href={`/maintenance/${m.id}`} className={rowTitleLink}>
                  {m.name}
                </Link>
                {m.subject !== m.name ? <span className="block text-[0.8rem] text-sd-muted">{m.subject}</span> : null}
              </span>
            </span>
          );
          const owner = m.technician?.name ?? "Unassigned";
          // The person's row colour, on the columns it applies to; in the Template View the ID
          // and the name share the first cell.
          const colour = rowColour(colours, colourValueOf(m, colours.by), layout);
          const tint = (...keys: string[]) => (colour && keys.some((k) => colourApplies(colours, k)) ? colourStyle(colour, colours.opacity) : undefined);
          const cells: Record<string, ReactNode> = {
            created: <Td className="whitespace-nowrap" style={tint("created")}>{formatDateTime(m.createdAt)}</Td>,
            schedule: <Td style={tint("schedule")}>{SCHEDULE_TYPE[m.recurrence]}</Td>,
            next: <Td style={tint("next")}>{next}</Td>,
            state: <Td style={tint("state")}>{stateCell}</Td>,
            requester: <Td style={tint("requester")}>{m.requester.name}</Td>,
            technician: <Td style={tint("technician")}>{owner}</Td>,
            group: <Td style={tint("group")}>{m.group?.name ?? "—"}</Td>,
            priority: <Td style={tint("priority")}>{m.priority?.name ?? "—"}</Td>,
            changeType: <Td style={tint("changeType")}>{m.changeType?.name ?? "—"}</Td>,
            lastRun: <Td className="whitespace-nowrap" style={tint("lastRun")}>{m.lastRunAt ? formatDateTime(m.lastRunAt) : "Never"}</Td>,
            runs: <Td style={tint("runs")}>{m.runCount}</Td>,
          };
          // The Template View's second line, as the reference's: what each module's record says first.
          const facts: [string, string][] =
            m.kind === "REQUEST"
              ? [["Created Time", formatDateTime(m.createdAt)], ["Requester Name", m.requester.name]]
              : m.kind === "CHANGE"
                ? [["Created Time", formatDateTime(m.createdAt)], ["Priority", m.priority?.name ?? "—"], ["Change Type", m.changeType?.name ?? "—"]]
                : [["Created Time", formatDateTime(m.createdAt)], ["Priority", m.priority?.name ?? "—"], ["Owner", m.technician?.name ?? m.group?.name ?? "—"]];
          return (
            <tr key={m.id} data-row={ref}>
              {canEdit && !mine.has(m.id) ? (
                <>
                  <Td style={tint("select")} />
                  <Td style={tint("actions")} />
                </>
              ) : canEdit ? (
                <>
                  <Td style={tint("select")}>
                    <input type="checkbox" form={FORM} name="ids" value={m.id} aria-label={`Select ${ref}`} className="h-4 w-4 accent-indigo-600" />
                  </Td>
                  <Td style={tint("actions")}>
                    <div className="flex items-start gap-1">
                      <details data-menu="row-actions" className="relative">
                        <summary aria-label={`Actions for ${ref}`} title="Actions" className="flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded text-slate-500 hover:bg-slate-100">
                          <Settings className="h-4 w-4" aria-hidden />
                        </summary>
                        {/* In the row's flow: the table scrolls sideways, which would clip a floating menu. */}
                        <div className="mt-1 w-32 rounded border border-sd-border bg-white py-1 shadow-sm">
                          <Link href={`/maintenance/${m.id}`} className={menuItem}>
                            Edit
                          </Link>
                          <ConfirmButton action={setMaintenanceActiveAction.bind(null, m.id, !m.isActive)} label={m.isActive ? "Suspend" : "Activate"} variant="menu" />
                          <ConfirmButton action={deleteOne.bind(null, m.id)} label="Delete" variant="menu" confirm={`Delete ${ref}? The records it raised stay.`} />
                        </div>
                      </details>
                      <ConfirmButton
                        action={generateNowAction.bind(null, m.id)}
                        label="▶"
                        ariaLabel={`Generate now from ${ref}`}
                        variant="ghost"
                        className="h-6 w-6 p-0 text-green-700"
                        confirm={`Raise a record from ${ref} now? The next scheduled run stays as it is.`}
                      />
                    </div>
                  </Td>
                </>
              ) : null}
              {template ? (
                <>
                  <Td style={tint("ref", "title")}>
                    <span className="flex items-start gap-2">
                      <ModuleIcon module={m.kind === "REQUEST" ? (m.template?.kind === "INCIDENT" ? "incident" : "service") : m.kind === "CHANGE" ? "change" : "task"} />
                      <span>
                        <span className="mr-1.5 text-sd-label">{ref}</span>
                        <Link href={`/maintenance/${m.id}`} className={rowTitleLink}>
                          {m.name}
                        </Link>
                        <span data-facts className="mt-1 block text-[0.75rem] text-sd-muted">
                          {facts.map(([k, v], i) => (
                            <Fragment key={k}>
                              {i ? <span className="mx-1.5 text-sd-border">|</span> : null}
                              {k} : <span className="text-sd-text">{v}</span>
                            </Fragment>
                          ))}
                        </span>
                      </span>
                    </span>
                  </Td>
                  {cells.schedule}
                  {cells.next}
                  {cells.state}
                </>
              ) : (
                <>
                  <Td className="whitespace-nowrap text-sd-label" style={tint("ref")}>
                    {ref}
                  </Td>
                  <Td style={tint("title")}>{title}</Td>
                  {columns.map((col) => (
                    <Fragment key={col.key}>{cells[col.key]}</Fragment>
                  ))}
                </>
              )}
            </tr>
          );
        })}
      </Table>
    </ListScreen>
  );
}

const cxLink = (on: boolean) => cx("inline-flex w-[1.8rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");

/** One row's Delete: the bulk action with that schedule alone. */
async function deleteOne(id: string) {
  "use server";
  const data = new FormData();
  data.append("ids", id);
  return deleteMaintenancesAction(undefined, data);
}
