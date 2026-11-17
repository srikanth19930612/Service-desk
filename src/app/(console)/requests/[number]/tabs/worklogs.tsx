import { totalCost } from "@/lib/costs";
import { moneyFormatter } from "@/lib/money";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, Select, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import type { RequestOptions } from "@/lib/requests/options";
import { timerMinutesNow } from "@/lib/requests/service-extras";
import { formatDateTime, formatDuration } from "@/lib/time";
import { logTime, removeWorklog, timer } from "../actions";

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
  const total = logs.reduce((s, l) => s + l.minutes, 0);
  const money = await moneyFormatter();
  const cost = totalCost(logs);
  // Phase 230: while the person's timer runs, Log time is "Add my worklog": filled from the timer
  // (the time it would log now, its comments), and logging stops it.
  const timed = running ? await timerMinutesNow(requestId, running.startedAt) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          Total time logged: {formatDuration(total)} · total cost {money(cost)}
        </p>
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
            <Td className="whitespace-nowrap">{formatDateTime(l.startedAt, timeZone)}</Td>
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
            <Field label="Hours" name="hours">
              <Input name="hours" type="number" min={0} defaultValue={timed === null ? 0 : Math.floor(timed / 60)} />
            </Field>
            <Field label="Minutes" name="minutes">
              <Input name="minutes" type="number" min={0} max={59} defaultValue={timed === null ? 15 : timed % 60} />
              <FieldError name="minutes" />
            </Field>
            <Field label="Type" name="worklogTypeId">
              <Select name="worklogTypeId" options={options.worklogType} placeholder="— None —" />
            </Field>
            <Field label="Description" name="description">
              <Input name="description" defaultValue={running?.description ?? ""} />
            </Field>
            <Field label="Other charges" name="otherCharges" hint="Travel, parts and the like.">
              <Input name="otherCharges" inputMode="decimal" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
