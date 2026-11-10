import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, Select } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDateTime, appTimeZone } from "@/lib/time";
import { addScheduleAction, deleteScheduleAction } from "../schedule-actions";

const WEEKDAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export async function SchedulePanel({ reportId }: { reportId: string }) {
  const [schedules, techs, site] = await Promise.all([
    db.reportSchedule.findMany({ where: { reportId }, orderBy: { createdAt: "asc" } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.site.findFirst({ orderBy: { createdAt: "asc" }, select: { timeZone: true } }),
  ]);
  const nameOf = new Map(techs.map((t) => [t.id, t.name]));
  const describe = (s: (typeof schedules)[number]) =>
    `${s.frequency === "DAILY" ? "Every day" : s.frequency === "WEEKLY" ? `Every ${WEEKDAYS[s.day] ?? "week"}` : `Monthly on day ${s.day}`} at ${String(s.hour).padStart(2, "0")}:00 (${s.timeZone})`;
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Email this report</h2>
      <p className="text-sm text-slate-500">Each person gets the report as they would see it, with a link that needs sign-in.</p>
      {schedules.length ? (
        <ul className="space-y-2 text-sm">
          {schedules.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2">
              <span>
                {describe(s)} · to {s.recipientIds.map((id) => nameOf.get(id) ?? "someone inactive").join(", ")}
                <span className="block text-xs text-slate-500">Next: {formatDateTime(s.nextRunAt)}</span>
              </span>
              <ConfirmButton action={deleteScheduleAction.bind(null, reportId, s.id)} label="Stop" variant="ghost" confirm="Stop emailing this report?" />
            </li>
          ))}
        </ul>
      ) : null}
      <ActionForm action={addScheduleAction.bind(null, reportId)} submitLabel="Add schedule" className="grid gap-3 sm:grid-cols-4">
        <Field label="How often" name="frequency" id="sched-frequency">
          <Select
            name="frequency"
            id="sched-frequency"
            options={[
              { value: "DAILY", label: "Daily" },
              { value: "WEEKLY", label: "Weekly" },
              { value: "MONTHLY", label: "Monthly" },
            ]}
            defaultValue="WEEKLY"
          />
        </Field>
        <Field label="Day" name="day" id="sched-day" hint="Weekly: 1 = Monday … 7 = Sunday. Monthly: 1 to 28.">
          <Input name="day" id="sched-day" type="number" min={1} max={28} defaultValue={1} />
          <FieldError name="day" />
        </Field>
        <Field label="Hour (0-23)" name="hour" id="sched-hour" hint={`In ${site?.timeZone ?? appTimeZone()}.`}>
          <Input name="hour" id="sched-hour" type="number" min={0} max={23} defaultValue={8} />
          <FieldError name="hour" />
        </Field>
        <Field label="Send to" name="recipientIds" id="sched-recipients">
          <select id="sched-recipients" name="recipientIds" multiple className="mt-1 block h-24 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm">
            {techs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <FieldError name="recipientIds" />
        </Field>
      </ActionForm>
    </Card>
  );
}
