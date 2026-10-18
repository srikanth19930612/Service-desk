import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Table, Td, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { WEEKDAYS, formatMinutes } from "@/lib/time";
import { deleteHours, deleteSpecialHours, saveHours, saveSpecialHours } from "../actions";

export default async function HoursEdit({ params }: PageProps<"/admin/operational-hours/[id]">) {
  await requireAdmin("admin.organization");
  const { id } = await params;
  const isNew = id === "new";
  const row = isNew ? null : await db.operationalHours.findUnique({ where: { id }, include: { days: true, exceptions: { orderBy: { date: "asc" } } } });
  if (!isNew && !row) notFound();
  const day = (weekday: number) =>
    row?.days.find((d) => d.weekday === weekday) ?? {
      isWorkingDay: weekday >= 1 && weekday <= 5,
      startMinute: 540,
      endMinute: 1080,
    };

  return (
    <div>
      <Link href="/admin/operational-hours" className="text-sm text-indigo-700 hover:underline">
        ← Operational hours
      </Link>
      <PageHeader
        title={isNew ? "New operational hours" : row!.name}
        actions={
          !isNew ? <ConfirmButton action={deleteHours.bind(null, id)} label="Delete" variant="danger" confirm="Delete this schedule?" /> : null
        }
      />
      <ActionForm action={saveHours.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={row?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={row?.description ?? undefined} />
        </Field>
        <Checkbox name="is24x7" label="Round the clock (24 x 7) — ignores the weekly hours below" defaultChecked={row?.is24x7} />
        <Checkbox name="isDefault" label="Default for sites without their own schedule" defaultChecked={row?.isDefault} />
        <fieldset className="min-w-0 rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium">Weekly hours</legend>
          <div className="space-y-2">
            {WEEKDAYS.map((name, weekday) => {
              const d = day(weekday);
              return (
                <div key={weekday} className="grid grid-cols-[5.5rem_auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 text-sm sm:grid-cols-[7rem_auto_1fr_1fr] sm:gap-3">
                  <span>{name}</span>
                  <input type="checkbox" name={`day${weekday}_working`} defaultChecked={d.isWorkingDay} aria-label={`${name} is a working day`} />
                  <input type="time" name={`day${weekday}_start`} defaultValue={formatMinutes(d.startMinute)} className="w-full min-w-0 rounded border border-slate-300 px-2 py-1" aria-label={`${name} start`} />
                  <input type="time" name={`day${weekday}_end`} defaultValue={formatMinutes(d.endMinute)} className="w-full min-w-0 rounded border border-slate-300 px-2 py-1" aria-label={`${name} end`} />
                  <div className="col-span-4">
                    <FieldError name={`day${weekday}`} />
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>
      </ActionForm>

      {row ? (
        <section className="mt-8 max-w-3xl space-y-3">
          <h2 className="font-semibold">Special operational hours</h2>
          <p className="text-sm text-slate-500">Different hours, or a closed day, on particular dates (for example a half day before a festival). They replace that weekday&apos;s hours.</p>
          <Table head={["Date", "Hours", "Note", ""]} empty="No special dates.">
            {row.exceptions.map((e) => (
              <tr key={e.id}>
                <Td>{e.date.toISOString().slice(0, 10)}</Td>
                <Td>{e.isWorkingDay ? `${formatMinutes(e.startMinute)}–${formatMinutes(e.endMinute)}` : "Closed"}</Td>
                <Td>{e.note ?? ""}</Td>
                <Td className="text-right">
                  <ConfirmButton action={deleteSpecialHours.bind(null, row.id, e.id)} label="Remove" variant="ghost" />
                </Td>
              </tr>
            ))}
          </Table>
          <Card className="p-4">
            <ActionForm action={saveSpecialHours.bind(null, row.id)} submitLabel="Save special hours" className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" name="date" id="special-date">
                <Input id="special-date" name="date" type="date" />
                <FieldError name="date" />
              </Field>
              <Field label="Opens" name="start" id="special-start">
                <Input id="special-start" name="start" type="time" defaultValue="09:00" />
                <FieldError name="start" />
              </Field>
              <Field label="Closes" name="end" id="special-end">
                <Input id="special-end" name="end" type="time" defaultValue="13:00" />
              </Field>
              <Field label="Note" name="note" id="special-note">
                <Input id="special-note" name="note" maxLength={200} />
              </Field>
              <div className="sm:col-span-4">
                <Checkbox name="closed" label="Closed all day" />
              </div>
            </ActionForm>
          </Card>
        </section>
      ) : null}
    </div>
  );
}
