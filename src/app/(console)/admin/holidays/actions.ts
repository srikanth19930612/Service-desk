"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";

const GroupSchema = z.object({ name: zText(), description: zOptionalText(), isDefault: zCheckbox });
const HolidaySchema = z.object({
  name: zText(),
  date: z.iso.date({ error: "Pick a date." }),
  recurring: zCheckbox,
});

export async function saveHolidayGroup(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const parsed = parseForm(GroupSchema, formData);
  if (!parsed.ok) return parsed.state;
  let groupId = id;
  try {
    const group = await db.$transaction(async (tx) => {
      if (parsed.data.isDefault) await tx.holidayGroup.updateMany({ data: { isDefault: false } });
      return id
        ? tx.holidayGroup.update({ where: { id }, data: parsed.data })
        : tx.holidayGroup.create({ data: parsed.data });
    });
    groupId = group.id;
    await audit({ actorId: user.id, action: id ? "update" : "create", entityType: "HolidayGroup", entityId: group.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/holidays");
  if (!id) redirect(`/admin/holidays/${groupId}`);
  return { ok: true };
}

export async function addHoliday(groupId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const parsed = parseForm(HolidaySchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    const holiday = await db.holiday.create({
      data: { holidayGroupId: groupId, name: parsed.data.name, date: new Date(parsed.data.date), recurring: parsed.data.recurring },
    });
    await audit({ actorId: user.id, action: "create", entityType: "Holiday", entityId: holiday.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err, "date");
  }
  revalidatePath(`/admin/holidays/${groupId}`);
  return { ok: true, message: "Holiday added." };
}

export async function deleteHoliday(groupId: string, holidayId: string): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  await db.holiday.delete({ where: { id: holidayId } });
  await audit({ actorId: user.id, action: "delete", entityType: "Holiday", entityId: holidayId });
  revalidatePath(`/admin/holidays/${groupId}`);
  return undefined;
}

export async function deleteHolidayGroup(id: string): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  try {
    await db.holidayGroup.delete({ where: { id } });
  } catch (err) {
    return dbErrorToState(err);
  }
  await audit({ actorId: user.id, action: "delete", entityType: "HolidayGroup", entityId: id });
  revalidatePath("/admin/holidays");
  redirect("/admin/holidays");
}
