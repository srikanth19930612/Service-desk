import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { WEEKDAYS, formatMinutes } from "@/lib/time";
import { deleteHours, saveHours } from "../actions";

export default async function HoursEdit({ params }: PageProps<"/admin/operational-hours/[id]">) {
  await requireAdmin("admin.organization");
  const { id } = await params;
  const isNew = id === "new";
  const row = isNew ? null : await db.operationalHours.findUnique({ where: { id }, include: { days: true } });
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
    </div>
  );
}
