import { CalendarDays, List, Settings } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { SelectAll } from "@/components/select-all";
import { ListScreen, listToolButton, menuItem, ModuleIcon, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { BulkForm } from "@/components/screens-client";
import { Badge, Card, Table, Td } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  MAINTENANCE_MODULES,
  MAINTENANCE_STATES,
  maintenanceRef,
  maintenanceState,
  MODULE_KIND,
  moduleOf,
  REQUEST_TYPES,
  requestTypeOf,
  SCHEDULE_TYPE,
  STATE_COLOUR,
  stateFilterOf,
  stateWhere,
} from "@/lib/maintenance/list";
import { pageNumber } from "@/lib/record-number";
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
  if (!can(user, "maintenance", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const canEdit = can(user, "maintenance", "edit");
  const adding = sp.new === "1" && canEdit;
  const page = pageNumber(sp.page);
  const mod = moduleOf(sp.module);
  const kind = MODULE_KIND[mod];
  const state = stateFilterOf(sp.state);
  const site = typeof sp.site === "string" && sp.site ? sp.site : "";
  const requestType = kind === "REQUEST" ? requestTypeOf(sp.type) : "both";
  const params = { module: mod, state, site, type: requestType };
  const href = (over: Record<string, string | number>) => `/maintenance?${new URLSearchParams(Object.entries({ ...params, ...over }).filter(([, v]) => v !== "" && v !== "all" && v !== "both").map(([k, v]) => [k, String(v)]))}`;

  const where: Prisma.MaintenanceScheduleWhereInput = {
    AND: [
      { kind },
      state === "all" ? {} : stateWhere(state),
      // A request schedule's site is the one it sets; otherwise its group's.
      site ? { OR: [{ requestFields: { path: ["siteId"], equals: site } }, { group: { siteId: site } }] } : {},
      requestType === "incident" ? { template: { kind: "INCIDENT" } } : requestType === "service" ? { OR: [{ templateId: null }, { template: { kind: "SERVICE_REQUEST" } }] } : {},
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
  const head =
    mod === "requests"
      ? ["ID", "Subject", "Created Time", "Schedule Type", "Next schedule", "Maintenance State"]
      : mod === "changes"
        ? ["Maintenance ID", "Title", "Schedule Type", "Next schedule", "Maintenance State", "Created Time", "Change Owner", "Priority", "Change Type"]
        : ["Maintenance ID", "Title", "Schedule Type", "Next schedule", "Maintenance State", "Priority", "Owner", "Group"];

  return (
    <ListScreen
      selector={
        <ViewSelector
          title={`Maintenance · ${MAINTENANCE_MODULES[mod]}`}
          count={String(total)}
          label="Maintenance modules"
          views={Object.entries(MAINTENANCE_MODULES).map(([key, label]) => ({ key, label, href: `/maintenance?module=${key}` }))}
          current={mod}
        />
      }
      right={
        <>
          <form method="get" aria-label="Maintenance filters" className="flex flex-wrap items-center gap-2 text-[0.8rem]">
            <input type="hidden" name="module" value={mod} />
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
            <Link href={href({})} aria-current="page" title="List" className="inline-flex w-[1.8rem] items-center justify-center rounded-l-[3px] bg-indigo-50 text-indigo-700">
              <List className="h-4 w-4" aria-hidden />
              <span className="sr-only">List</span>
            </Link>
            <Link href="/maintenance/calendar" title="Calendar" className="inline-flex w-[1.8rem] items-center justify-center rounded-r-[3px] text-slate-600 hover:bg-slate-50">
              <CalendarDays className="h-4 w-4" aria-hidden />
              <span className="sr-only">Calendar</span>
            </Link>
          </nav>
        </>
      }
      toolbar={
        canEdit && !adding ? (
          <>
            <NewSplitButton href="/maintenance?new=1" label="New maintenance" />
            <button type="submit" form={FORM} name="op" value="delete" className={listToolButton}>
              Delete
            </button>
          </>
        ) : null
      }
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => href({ page: n })} />}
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
          const ref = maintenanceRef(m);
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
          return (
            <tr key={m.id}>
              {canEdit ? (
                <>
                  <Td>
                    <input type="checkbox" form={FORM} name="ids" value={m.id} aria-label={`Select ${ref}`} className="h-4 w-4 accent-indigo-600" />
                  </Td>
                  <Td>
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
              <Td className="whitespace-nowrap text-sd-label">{ref}</Td>
              <Td>{title}</Td>
              {mod === "requests" ? (
                <>
                  <Td className="whitespace-nowrap">{formatDateTime(m.createdAt)}</Td>
                  <Td>{SCHEDULE_TYPE[m.recurrence]}</Td>
                  <Td>{next}</Td>
                  <Td>{stateCell}</Td>
                </>
              ) : (
                <>
                  <Td>{SCHEDULE_TYPE[m.recurrence]}</Td>
                  <Td>{next}</Td>
                  <Td>{stateCell}</Td>
                  {mod === "changes" ? (
                    <>
                      <Td className="whitespace-nowrap">{formatDateTime(m.createdAt)}</Td>
                      <Td>{m.technician?.name ?? "Unassigned"}</Td>
                      <Td>{m.priority?.name ?? "—"}</Td>
                      <Td>{m.changeType?.name ?? "—"}</Td>
                    </>
                  ) : (
                    <>
                      <Td>{m.priority?.name ?? "—"}</Td>
                      <Td>{m.technician?.name ?? "Unassigned"}</Td>
                      <Td>{m.group?.name ?? "—"}</Td>
                    </>
                  )}
                </>
              )}
            </tr>
          );
        })}
      </Table>
    </ListScreen>
  );
}

/** One row's Delete: the bulk action with that schedule alone. */
async function deleteOne(id: string) {
  "use server";
  const data = new FormData();
  data.append("ids", id);
  return deleteMaintenancesAction(undefined, data);
}
