"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";

const SiteSchema = z.object({
  name: zText(),
  description: zOptionalText(),
  timeZone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz) || tz === "UTC", {
    error: "Choose a valid time zone.",
  }),
  regionId: zOptionalId,
  operationalHoursId: zOptionalId,
  holidayGroupId: zOptionalId,
  isActive: zCheckbox,
});

export async function saveSite(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const parsed = parseForm(SiteSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    const site = id
      ? await db.site.update({ where: { id }, data: parsed.data })
      : await db.site.create({ data: parsed.data });
    await audit({ actorId: user.id, action: id ? "update" : "create", entityType: "Site", entityId: site.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/sites");
  redirect("/admin/sites");
}

export async function deleteSite(id: string): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const inUse = await db.user.count({ where: { siteId: id } });
  if (inUse) return { error: `This site has ${inUse} user(s). Move them or deactivate the site instead.` };
  try {
    await db.site.delete({ where: { id } });
  } catch (err) {
    return dbErrorToState(err);
  }
  await audit({ actorId: user.id, action: "delete", entityType: "Site", entityId: id });
  revalidatePath("/admin/sites");
  redirect("/admin/sites");
}
