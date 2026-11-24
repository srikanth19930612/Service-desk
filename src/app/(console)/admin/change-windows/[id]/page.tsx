import { appTimeZone } from "@/lib/time";
import { notFound } from "next/navigation";
import { DateTime } from "luxon";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { deleteWindow, saveWindow } from "../../change-admin/actions";

const WEEKDAYS = [
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
  [7, "Sunday"],
] as const;

export default async function WindowEdit({ params }: PageProps<"/admin/change-windows/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const w = isNew ? null : await db.changeWindow.findUnique({ where: { id } });
  if (!isNew && !w) notFound();
  // Phase 297: the window's own change types stay listed (marked) once switched off. Ticking none
  // means every change type, so dropping them on save widened the window to every change.
  const [types, sites] = await Promise.all([
    db.changeType.findMany({ where: listedOrChosen({ isActive: true }, w?.changeTypeIds ?? []), orderBy: { sortOrder: "asc" } }),
    db.site.findMany({ select: { timeZone: true } }),
  ]);
  const zones = [...new Set([appTimeZone(), "UTC", ...sites.map((s) => s.timeZone), ...(w ? [w.timeZone] : [])])];
  const zone = w?.timeZone ?? sites[0]?.timeZone ?? appTimeZone();
  const start = w ? DateTime.fromJSDate(w.startsAt, { zone }).toFormat("yyyy-LL-dd'T'HH:mm") : "";
  const until = w?.until ? DateTime.fromJSDate(w.until, { zone }).toFormat("yyyy-LL-dd") : "";

  return (
    <div>
      <PageHeader back={{ href: "/admin/change-windows", label: "Freeze and maintenance windows" }}
        title={isNew ? "New window" : `Edit ${w!.name}`}
        actions={!isNew ? <ConfirmButton action={deleteWindow.bind(null, id)} label="Delete" variant="danger" confirm="Delete this window?" /> : null}
      />
      <ActionForm action={saveWindow.bind(null, isNew ? null : id)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={w?.name} />
            <FieldError name="name" />
          </Field>
          <Field label="Kind" name="kind">
            <Select
              name="kind"
              options={[
                { value: "FREEZE", label: "Freeze window (no changes)" },
                { value: "MAINTENANCE", label: "Maintenance window (approved slot)" },
              ]}
              defaultValue={w?.kind ?? "FREEZE"}
            />
          </Field>
        </div>
        <Field label="Description" name="description">
          <Input name="description" defaultValue={w?.description ?? ""} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="First start" name="start">
            <Input name="start" type="datetime-local" defaultValue={start} />
            <FieldError name="start" />
          </Field>
          <Field label="Length (hours)" name="durationHours">
            <Input name="durationHours" type="number" min={0.25} step="0.25" defaultValue={w ? w.durationMinutes / 60 : 8} />
            <FieldError name="durationHours" />
          </Field>
          <Field label="Time zone" name="timeZone">
            <Select name="timeZone" options={zones.map((z) => ({ value: z, label: z }))} defaultValue={zone} />
            <FieldError name="timeZone" />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Repeats" name="recurrence">
            <Select
              name="recurrence"
              options={[
                { value: "NONE", label: "Does not repeat" },
                { value: "DAILY", label: "Daily" },
                { value: "WEEKLY", label: "Weekly" },
                { value: "MONTHLY", label: "Monthly (same day)" },
              ]}
              defaultValue={w?.recurrence ?? "NONE"}
            />
          </Field>
          <Field label="Every" name="interval" hint="1 = every day / week / month">
            <Input name="interval" type="number" min={1} max={52} defaultValue={w?.interval ?? 1} />
          </Field>
          <Field label="Ends on (optional)" name="until">
            <Input name="until" type="date" defaultValue={until} />
            <FieldError name="until" />
          </Field>
        </div>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">On these days (weekly only)</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {WEEKDAYS.map(([n, label]) => (
              <Checkbox key={n} name="weekdays" value={String(n)} label={label} defaultChecked={w?.weekdays.includes(n)} />
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">None ticked means the weekday of the first start.</p>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Applies to</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {types.map((t) => (
              <Checkbox key={t.id} name="changeTypeIds" value={t.id} label={choiceLabel(t.name, t.isActive)} defaultChecked={w?.changeTypeIds.includes(t.id)} />
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">None ticked means every change. Emergency changes are never blocked by a freeze.</p>
        </fieldset>
        <Checkbox name="isActive" label="Active" defaultChecked={w ? w.isActive : true} />
      </ActionForm>
    </div>
  );
}
