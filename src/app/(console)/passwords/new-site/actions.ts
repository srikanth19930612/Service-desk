"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";
import { appTimeZone } from "@/lib/time";
import { requireNewSite } from "./right";

const Schema = z.object({ customerId: zOptionalId, name: zText(200), description: zOptionalText(2000) });

/** Phase 512: a site added from Passwords; its hardware and applications come next, so the way back is to it. */
export async function addSiteAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireNewSite();
  const parsed = parseForm(Schema, formData);
  if (!parsed.ok) return parsed.state;
  const { customerId } = parsed.data;
  if (customerId && !(await db.customer.findFirst({ where: { id: customerId, isActive: true }, select: { id: true } }))) return { error: "Check the highlighted fields.", fieldErrors: { customerId: ["Choose a customer from the list."] } };
  let id: string;
  try {
    id = await db.$transaction(async (tx) => {
      const site = await tx.site.create({ data: { ...parsed.data, timeZone: appTimeZone() }, select: { id: true } });
      await audit({ actorId: user.id, action: "create", entityType: "Site", entityId: site.id, changes: parsed.data }, tx);
      return site.id;
    });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/passwords", "layout");
  revalidatePath("/admin/sites");
  redirect(`/passwords?site=${id}`);
}
