"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: "Use HH:MM." });
const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const HoursSchema = z.object({ name: zText(), description: zOptionalText(), is24x7: zCheckbox, isDefault: zCheckbox });

export async function saveHours(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const raw = formToObject(formData);
  const parsed = HoursSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const days: { weekday: number; isWorkingDay: boolean; startMinute: number; endMinute: number }[] = [];
  const fieldErrors: Record<string, string[]> = {};
  for (let weekday = 0; weekday < 7; weekday++) {
    const isWorkingDay = raw[`day${weekday}_working`] === "on";
    const start = time.safeParse(raw[`day${weekday}_start`] ?? "09:00");
    const end = time.safeParse(raw[`day${weekday}_end`] ?? "18:00");
    if (!start.success || !end.success) {
      fieldErrors[`day${weekday}`] = ["Use HH:MM times."];
      continue;
    }
    const startMinute = toMinutes(start.data);
    const endMinute = toMinutes(end.data);
    if (isWorkingDay && endMinute <= startMinute) fieldErrors[`day${weekday}`] = ["End must be after start."];
    days.push({ weekday, isWorkingDay, startMinute, endMinute });
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  try {
    const saved = await db.$transaction(async (tx) => {
      if (parsed.data.isDefault) await tx.operationalHours.updateMany({ data: { isDefault: false } });
      const row = id
        ? await tx.operationalHours.update({ where: { id }, data: parsed.data })
        : await tx.operationalHours.create({ data: parsed.data });
      await tx.operationalHoursDay.deleteMany({ where: { operationalHoursId: row.id } });
      await tx.operationalHoursDay.createMany({ data: days.map((d) => ({ ...d, operationalHoursId: row.id })) });
      return row;
    });
    await audit({
      actorId: user.id,
      action: id ? "update" : "create",
      entityType: "OperationalHours",
      entityId: saved.id,
      changes: { ...parsed.data, days },
    });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/operational-hours");
  redirect("/admin/operational-hours");
}

export async function deleteHours(id: string): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const row = await db.operationalHours.findUnique({ where: { id } });
  if (row?.isDefault) return { error: "The default operational hours cannot be deleted." };
  try {
    await db.operationalHours.delete({ where: { id } });
  } catch (err) {
    return dbErrorToState(err);
  }
  await audit({ actorId: user.id, action: "delete", entityType: "OperationalHours", entityId: id });
  revalidatePath("/admin/operational-hours");
  redirect("/admin/operational-hours");
}

// Special hours on given dates ----------------------------------------------------------------

/** Adds (or replaces) the hours for one date; "closed" makes it a non-working day. */
export async function saveSpecialHours(hoursId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const raw = formToObject(formData);
  const date = String(raw.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { fieldErrors: { date: ["Pick a date."] } };
  const closed = raw.closed === "on";
  let startMinute = 0;
  let endMinute = 0;
  if (!closed) {
    const s = time.safeParse(raw.start);
    const e = time.safeParse(raw.end);
    if (!s.success || !e.success) return { fieldErrors: { start: ["Use HH:MM for both times."] } };
    startMinute = toMinutes(s.data);
    endMinute = toMinutes(e.data);
    if (endMinute <= startMinute) return { fieldErrors: { start: ["The end must be after the start."] } };
  }
  const note = String(raw.note ?? "").trim().slice(0, 200) || null;
  const data = { isWorkingDay: !closed, startMinute, endMinute, note };
  const day = new Date(`${date}T00:00:00Z`);
  const row = await db.operationalHoursException.upsert({
    where: { operationalHoursId_date: { operationalHoursId: hoursId, date: day } },
    create: { operationalHoursId: hoursId, date: day, ...data },
    update: data,
  });
  await audit({ actorId: user.id, action: "update", entityType: "OperationalHours", entityId: hoursId, changes: { specialDate: date, ...data, exceptionId: row.id } });
  revalidatePath(`/admin/operational-hours/${hoursId}`);
  return { ok: true, message: "Special hours saved. New SLA clocks use them." };
}

export async function deleteSpecialHours(hoursId: string, exceptionId: string): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  await db.operationalHoursException.deleteMany({ where: { id: exceptionId, operationalHoursId: hoursId } });
  await audit({ actorId: user.id, action: "update", entityType: "OperationalHours", entityId: hoursId, changes: { removedSpecialDate: exceptionId } });
  revalidatePath(`/admin/operational-hours/${hoursId}`);
  return { ok: true };
}
