import { moneyFormatter } from "@/lib/money";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, Select, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import type { RequestOptions } from "@/lib/requests/options";
import { timerMinutesNow } from "@/lib/requests/service-extras";
import { worklogSummary } from "@/lib/requests/worklog-entry";
import { getSetting } from "@/lib/settings";
import { formatDate, formatDateTime, formatDuration, formatTime } from "@/lib/time";
import { logTime, removeWorklog, timer } from "../actions";
import { WorklogFields } from "./worklog-fields";

export async function WorklogsTab({
  requestId,
  userId,
  options,
  canEdit,
  timeZone,
}: {
  requestId: string;
  userId: string;
  options: RequestOptions;
  canEdit: boolean;
  timeZone?: string;
}) {
  const logs = await db.worklog.findMany({
    where: { requestId },
    orderBy: { startedAt: "desc" },
    include: { technician: { select: { name: true } }, worklogType: { select: { name: true } } },
  });
  const running = logs.find((l) => !l.endedAt && l.technicianId === userId);
  const money = await moneyFormatter();
  // Phase 245: the reference's totals: the technicians' time and charges, the other charges, and the whole.
  const sum = worklogSummary(logs.filter((l) => l.endedAt));
  // Phase 230: while the person's timer runs, Log time is "Add my worklog": filled from the timer
  // (the time it would log now, its comments), and logging stops it.
  const timed = running ? await timerMinutesNow(requestId, running.startedAt) : null;
  // Phase 245: the owners on offer (active technicians, the person first) with their hourly costs.
  const ownerIds = [userId, ...options.technician.map((t) => t.value).filter((id) => id !== userId)];
  // Phase 250: Include non operational hours starts as the request setting says (the reference's
  // "Include non-operational hours while calculating 'Time Spent' on the newly added worklog").
  const [people, currency, nonOperational] = canEdit
    ? await Promise.all([
        db.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true, costPerHour: true } }),
        getSetting("operations").then((s) => s.currency),
        getSetting("requests").then((s) => s.worklogIncludeNonOperational),
      ])
    : [[], "", false];
  const owners = ownerIds.flatMap((id) => {
    const p = people.find((x) => x.id === id);
    return p ? [{ value: p.id, label: p.name, rate: p.costPerHour === null ? "" : String(Number(p.costPerHour)) }] : [];
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Table head={["Worklog", "Time spent", "Charges"]}>
          <tr>
            <Td>Technicians</Td>
            <Td className="tabular-nums">{formatDuration(sum.technicians.minutes)}</Td>
            <Td className="tabular-nums">{money(sum.technicians.charges)}</Td>
          </tr>
          <tr>
            <Td>Others</Td>
            <Td>—</Td>
            <Td className="tabular-nums">{money(sum.others.charges)}</Td>
          </tr>
          <tr className="font-semibold">
            <Td>Total</Td>
            <Td className="tabular-nums">{formatDuration(sum.total.minutes)}</Td>
            <Td className="tabular-nums">{money(sum.total.charges)}</Td>
          </tr>
        </Table>
        {canEdit ? (
          <ConfirmButton
            action={timer.bind(null, requestId)}
            label={running ? `Stop timer (started ${formatDateTime(running.startedAt, timeZone)})` : "Start timer"}
            variant={running ? "danger" : "primary"}
          />
        ) : null}
      </div>
      <Table head={["When", "Technician", "Type", "Time", "Cost", "Description", ""]} empty="No time logged.">
        {logs.map((l) => (
          <tr key={l.id}>
            <Td className="whitespace-nowrap">
              {formatDateTime(l.startedAt, timeZone)}
              {l.endedAt ? (
                <span className="block text-xs text-slate-500">
                  to {formatDate(l.endedAt, timeZone) === formatDate(l.startedAt, timeZone) ? formatTime(l.endedAt, timeZone) : formatDateTime(l.endedAt, timeZone)}
                </span>
              ) : null}
            </Td>
            <Td>{l.technician.name}</Td>
            <Td>{l.worklogType?.name ?? "—"}</Td>
            <Td>{l.endedAt ? formatDuration(l.minutes) : <span className="text-amber-700">Running</span>}</Td>
            <Td className="tabular-nums">{money(Number(l.cost) + Number(l.otherCharges))}</Td>
            <Td className="whitespace-pre-wrap">{l.description ?? ""}</Td>
            <Td className="text-right">
              {canEdit ? <ConfirmButton action={removeWorklog.bind(null, requestId, l.id)} label="Delete" variant="ghost" confirm="Delete this entry?" /> : null}
            </Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <Card className="scroll-mt-20 p-4" id="log-time">
          <h2 className="mb-3 text-sm font-semibold">Log time</h2>
          {running ? <p className="mb-3 text-[0.8125rem] text-amber-800">Adding the worklog stops your worklog timer, started {formatDateTime(running.startedAt, timeZone)}.</p> : null}
          <ActionForm action={logTime.bind(null, requestId)} submitLabel="Log time" className="grid gap-3 sm:grid-cols-4">
            <WorklogFields
              owners={owners}
              me={userId}
              currency={currency}
              hours={timed === null ? "" : String(Math.floor(timed / 60))}
              minutes={timed === null ? "" : String(timed % 60)}
              executed={
                <>
                  <Field label="Worklog type" name="worklogTypeId">
                    <Select name="worklogTypeId" options={options.worklogType} placeholder="— None —" />
                  </Field>
                  <Field label="Start" name="startedAt" hint="When the work began (optional).">
                    <Input name="startedAt" type="datetime-local" />
                    <FieldError name="startedAt" />
                  </Field>
                  <Field label="End" name="endedAt" hint="Left blank: now, or the start plus the time taken.">
                    <Input name="endedAt" type="datetime-local" />
                    <FieldError name="endedAt" />
                  </Field>
                  <label className="flex items-center gap-2 self-end pb-2 text-[0.8125rem] text-sd-text sm:col-span-4">
                    <input type="checkbox" name="includeNonOperational" defaultChecked={nonOperational} />
                    Include non operational hours
                  </label>
                </>
              }
            />
            <div className="sm:col-span-3">
              <Field label="Description" name="description">
                <Input name="description" defaultValue={running?.description ?? ""} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-[0.8125rem] text-sd-text sm:col-span-4">
              <input type="checkbox" name="firstResponse" />
              Consider this worklog addition as first response
            </label>
            <p className="text-xs text-sd-muted sm:col-span-4">
              Tech charges = time taken × cost per hour; total charges = tech charges + other charges. Left blank, the time taken is worked out from the start and end, in the working hours of the request&apos;s site unless non operational hours are included.
            </p>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
