import { DateTime } from "luxon";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { ActionGroup, BackButton, MetaChip, MetaField, MetaSep, ModuleIcon, PropertiesPanel, PropRow, PropSection, RecordScreen } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { HistoryTab } from "@/components/work-tabs";
import { TASK_STATUS_LABEL, activityWhereFor } from "@/lib/activities";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import {
  GENERATED_PERIODS,
  generatedPeriodOf,
  generatedRange,
  MAINTENANCE_STATES,
  maintenanceRef,
  maintenanceState,
  moduleOfKind,
  monthDays,
  SCHEDULE_TYPE,
  STATE_COLOUR,
} from "@/lib/maintenance/list";
import { runsBetween } from "@/lib/maintenance/service";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { deleteMaintenanceAction, generateNowAction, saveMaintenanceAction, setMaintenanceActiveAction } from "../actions";
import { MaintenanceForm } from "../maintenance-form";
import { loadMaintenanceOptions } from "../options";

const HISTORY = {
  "maintenance.created": "Schedule added",
  "maintenance.updated": "Schedule changed",
  "maintenance.run": "Ran",
  "maintenance.failed": "Run failed",
  "maintenance.generated": "Raised now (outside the schedule)",
  "maintenance.suspended": "Suspended",
  "maintenance.activated": "Activated",
};

const KIND_LABEL = { REQUEST: "Request", CHANGE: "Change", TASK: "Task" } as const;
const GENERATED_TAB = { REQUEST: "Generated Requests", CHANGE: "Generated Changes", TASK: "Generated Tasks" } as const;

type Generated = { key: string; ref: string; title: string; href: string; requester: string | null; technician: string | null; dueAt: Date | null; status: string; createdAt: Date };

/** The reference's maintenance record: details, the records it raised and its history, with a month calendar beside. */
export default async function MaintenanceSchedulePage({ params, searchParams }: PageProps<"/maintenance/[id]">) {
  const user = await requireUser();
  if (!can(user, "maintenance", "view")) redirect("/forbidden");
  const { id } = await params;
  const sp = await searchParams;
  const named = { select: { id: true, name: true, email: true } };
  const m = await db.maintenanceSchedule.findUnique({ where: { id }, include: { requester: named, technician: named, group: { select: { name: true } }, priority: { select: { name: true } } } });
  if (!m) notFound();
  const canEdit = can(user, "maintenance", "edit");
  const ref = maintenanceRef(m);
  const state = maintenanceState(m);
  const tab = sp.tab === "generated" || sp.tab === "history" ? sp.tab : "details";
  const zone = viewerTimeZone();
  const now = DateTime.now().setZone(zone);
  const asked = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? DateTime.fromFormat(sp.month, "yyyy-MM", { zone }) : null;
  const month = (asked?.isValid ? asked : now).startOf("month");
  const first = await firstWeekday();
  const here = (over: Record<string, string>) => `/maintenance/${id}?${new URLSearchParams({ ...(tab === "details" ? {} : { tab }), ...(sp.month ? { month: String(sp.month) } : {}), ...(sp.period ? { period: String(sp.period) } : {}), ...over })}`;

  // The month around the record: days a record was raised, and runs still to come.
  const gridFrom = month.minus({ days: 7 }).toJSDate();
  const gridTo = month.plus({ months: 1, days: 7 }).toJSDate();
  const raisedOn = (await db.maintenanceRun.findMany({ where: { scheduleId: id, ok: true, ranAt: { gte: gridFrom, lt: gridTo } }, select: { ranAt: true } })).map((r) => r.ranAt);
  const from = new Date(Math.max(now.toMillis(), gridFrom.getTime()));
  const toCome = m.isActive && from < gridTo ? runsBetween(m, from, gridTo) : [];
  const days = monthDays(month, first, now, raisedOn, toCome);

  const tabs = [
    { key: "details", label: "Details", href: `/maintenance/${id}` },
    { key: "generated", label: GENERATED_TAB[m.kind], href: `/maintenance/${id}?tab=generated` },
    { key: "history", label: "History", href: `/maintenance/${id}?tab=history` },
  ];

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href={`/maintenance?module=${moduleOfKind(m.kind)}`} label="Maintenance" />
          {canEdit ? (
            <ActionGroup>
              <ConfirmButton action={generateNowAction.bind(null, id)} label="Generate now" variant="group" confirm="Raise a record from this schedule now? The next scheduled run stays as it is." />
              <ConfirmButton action={setMaintenanceActiveAction.bind(null, id, !m.isActive)} label={m.isActive ? "Suspend" : "Activate"} variant="group" />
              <ConfirmButton action={deleteMaintenanceAction.bind(null, id)} label="Delete" variant="group" confirm="Delete this schedule? Records it already raised stay." />
            </ActionGroup>
          ) : null}
        </>
      }
      icon={<ModuleIcon module="maintenance" size="lg" />}
      reference={ref}
      title={m.name}
      badges={<Badge color={STATE_COLOUR[state]}>{MAINTENANCE_STATES[state]}</Badge>}
      meta={
        <>
          <MetaChip>Maintenance - {KIND_LABEL[m.kind]}</MetaChip>
          <MetaSep />
          <MetaField label="Priority">{m.priority?.name ?? "Not Assigned"}</MetaField>
          <MetaSep />
          <span>
            Requested by {m.requester.name} on {formatDateTime(m.createdAt, zone)}
          </span>
        </>
      }
      tabs={tabs}
      current={tab}
      aside={
        <PropertiesPanel title="Schedule">
          <PropRow label="Maintenance ID">{ref}</PropRow>
          <div className="py-2" role="group" aria-label={`Runs in ${month.toFormat("LLLL yyyy")}`}>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[0.9333rem] font-semibold text-sd-title">{month.toFormat("LLLL yyyy")}</span>
              <span className="flex gap-1">
                <Link href={here({ month: month.minus({ months: 1 }).toFormat("yyyy-MM") })} aria-label="Previous month" className="rounded px-1.5 hover:bg-slate-100">
                  ‹
                </Link>
                <Link href={here({ month: month.plus({ months: 1 }).toFormat("yyyy-MM") })} aria-label="Next month" className="rounded px-1.5 hover:bg-slate-100">
                  ›
                </Link>
              </span>
            </div>
            <div className="grid grid-cols-7 gap-y-1 text-center text-[0.7333rem]">
              {days.slice(0, 7).map((d) => (
                <span key={`h${d.date}`} className="text-sd-muted">
                  {DateTime.fromISO(d.date).toFormat("ccc")}
                </span>
              ))}
              {days.map((d) => (
                <span
                  key={d.date}
                  title={d.generated ? "Generated" : d.scheduled ? "Scheduled" : undefined}
                  className={[
                    "mx-auto flex h-6 w-6 items-center justify-center rounded-full",
                    !d.inMonth ? "text-slate-300" : d.weekend ? "text-red-600" : "text-sd-text",
                    d.today ? "ring-1 ring-[#2a78d6]" : "",
                  ].join(" ")}
                  style={d.generated ? { background: "#1baf7a40" } : d.scheduled ? { background: "#2a78d640" } : undefined}
                >
                  {d.day}
                  {d.generated ? <span className="sr-only"> generated</span> : d.scheduled ? <span className="sr-only"> scheduled</span> : null}
                </span>
              ))}
            </div>
            <p className="mt-2 flex gap-3 text-[0.7333rem] text-sd-muted">
              Legend:
              <span className="flex items-center gap-1">
                <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "#1baf7a" }} />
                Generated
              </span>
              <span className="flex items-center gap-1">
                <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "#2a78d6" }} />
                Scheduled
              </span>
            </p>
          </div>
          <PropSection title="Schedule details">
            <PropRow label="Frequency">
              {SCHEDULE_TYPE[m.recurrence]}
              {m.recurrence !== "NONE" && m.interval > 1 ? `, every ${m.interval}` : ""}
            </PropRow>
            <PropRow label="Next schedule">{m.isActive && m.nextRunAt ? formatDateTime(m.nextRunAt, zone) : "—"}</PropRow>
            <PropRow label="Last run">{m.lastRunAt ? formatDateTime(m.lastRunAt, zone) : "Never"}</PropRow>
            <PropRow label="Runs">{m.runCount}</PropRow>
          </PropSection>
        </PropertiesPanel>
      }
    >
      {tab === "generated" ? (
        <GeneratedTab user={user} schedule={m} period={generatedPeriodOf(sp.period)} zone={zone} hrefFor={(period) => here({ tab: "generated", period })} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "MaintenanceSchedule", id }} labels={HISTORY} />
      ) : canEdit ? (
        <MaintenanceForm action={saveMaintenanceAction.bind(null, id)} options={await loadMaintenanceOptions(user, m.assetIds)} values={m} requester={m.requester} submitLabel="Save schedule" />
      ) : (
        <div className="grid gap-x-8 sm:grid-cols-2">
          <PropRow label="Subject">{m.subject}</PropRow>
          <PropRow label="Raises">{KIND_LABEL[m.kind]}</PropRow>
          <PropRow label="Requester">{m.requester.name}</PropRow>
          <PropRow label="Group">{m.group?.name}</PropRow>
          <PropRow label="Technician">{m.technician?.name ?? "Not Assigned"}</PropRow>
          <PropRow label="Priority">{m.priority?.name ?? "Not Assigned"}</PropRow>
          <PropRow label="First run">{formatDateTime(m.startsAt, zone)}</PropRow>
          <PropRow label="Ends">{m.until ? formatDateTime(m.until, zone) : "Never"}</PropRow>
          {m.description ? <p className="col-span-full mt-2 whitespace-pre-wrap text-[0.8667rem]">{m.description}</p> : null}
        </div>
      )}
    </RecordScreen>
  );
}

/** The records the schedule raised, each kept to what the person may see of its own module. */
async function GeneratedTab({
  user,
  schedule,
  period,
  zone,
  hrefFor,
}: {
  user: Awaited<ReturnType<typeof requireUser>>;
  schedule: { id: string; kind: "REQUEST" | "CHANGE" | "TASK" };
  period: ReturnType<typeof generatedPeriodOf>;
  zone: string;
  hrefFor: (period: string) => string;
}) {
  const range = generatedRange(period, DateTime.now().setZone(zone));
  const runs = await db.maintenanceRun.findMany({ where: { scheduleId: schedule.id, ok: true, recordId: { not: null }, ...(range ? { ranAt: { gte: range.from, lt: range.to } } : {}) }, select: { recordId: true } });
  const ids = runs.map((r) => r.recordId!);
  const rows: Generated[] = [];
  const named = { select: { name: true } };
  if (schedule.kind === "REQUEST") {
    const scope = requestWhereFor(user, "view");
    const prefixes = await getSetting("requests");
    if (scope)
      for (const r of await db.request.findMany({ where: { AND: [scope, { id: { in: ids } }] }, include: { requester: named, technician: named, status: { select: { name: true } } }, orderBy: { number: "desc" } }))
        rows.push({ key: r.id, ref: formatRef(r, prefixes), title: r.subject, href: `/requests/${r.number}`, requester: r.requester.name, technician: r.technician?.name ?? null, dueAt: r.resolutionDueAt, status: r.status.name, createdAt: r.createdAt });
  } else if (schedule.kind === "CHANGE") {
    const scope = changeWhereFor(user, "view");
    const itsm = await getSetting("itsm");
    if (scope)
      for (const c of await db.change.findMany({ where: { AND: [scope, { id: { in: ids }, isDeleted: false }] }, include: { requester: named, owner: named, status: { select: { name: true } } }, orderBy: { number: "desc" } }))
        rows.push({ key: c.id, ref: `${itsm.changePrefix}${c.number}`, title: c.title, href: `/changes/${c.number}`, requester: c.requester?.name ?? null, technician: c.owner?.name ?? null, dueAt: c.scheduledEnd, status: c.status.name, createdAt: c.createdAt });
  } else {
    const scope = activityWhereFor(user, "view");
    if (scope)
      for (const a of await db.activity.findMany({ where: { AND: [scope, { id: { in: ids } }] }, include: { owner: named }, orderBy: { createdAt: "desc" } }))
        rows.push({ key: a.id, ref: "", title: a.title, href: `/activities/${a.id}`, requester: null, technician: a.owner?.name ?? null, dueAt: a.dueAt, status: TASK_STATUS_LABEL[a.status], createdAt: a.createdAt });
  }
  const hidden = ids.length - rows.length;
  const noun = schedule.kind === "REQUEST" ? "requests" : schedule.kind === "CHANGE" ? "changes" : "tasks";
  return (
    <section aria-label={`Generated ${noun}`} className="space-y-3">
      <nav aria-label="Generated period" className="flex flex-wrap gap-1 text-[0.8rem]">
        {Object.entries(GENERATED_PERIODS).map(([k, v]) => (
          <Link key={k} href={hrefFor(k)} aria-current={k === period ? "page" : undefined} className={k === period ? "rounded bg-indigo-50 px-2 py-0.5 text-indigo-700" : "rounded px-2 py-0.5 text-sd-text hover:bg-slate-50"}>
            {v}
          </Link>
        ))}
      </nav>
      <Table head={["ID", schedule.kind === "REQUEST" ? "Subject" : "Title", "Requester Name", schedule.kind === "TASK" ? "Owner" : "Technician", "Due by date", "Status", "Created Date"]} empty={`No ${noun} raised${period === "all" ? " yet" : " in this period"}.`}>
        {rows.map((r) => (
          <tr key={r.key}>
            <Td className="whitespace-nowrap text-sd-label">{r.ref || "—"}</Td>
            <Td>
              <Link href={r.href} className="text-indigo-700 hover:underline">
                {r.title}
              </Link>
            </Td>
            <Td>{r.requester ?? "—"}</Td>
            <Td>{r.technician ?? "—"}</Td>
            <Td className="whitespace-nowrap">{r.dueAt ? formatDateTime(r.dueAt, zone) : "—"}</Td>
            <Td>{r.status}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(r.createdAt, zone)}</Td>
          </tr>
        ))}
      </Table>
      {hidden > 0 ? (
        <p className="text-[0.8rem] text-sd-muted">
          {hidden} more {hidden === 1 ? noun.slice(0, -1) : noun} that you cannot see, or since deleted.
        </p>
      ) : null}
    </section>
  );
}
