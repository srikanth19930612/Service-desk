"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";

const DepartmentSchema = z.object({
  name: zText(),
  description: zOptionalText(),
  siteId: zOptionalId,
  headId: zOptionalId,
});

export async function saveDepartment(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const parsed = parseForm(DepartmentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    const dept = id
      ? await db.department.update({ where: { id }, data: parsed.data })
      : await db.department.create({ data: parsed.data });
    await audit({ actorId: user.id, action: id ? "update" : "create", entityType: "Department", entityId: dept.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/departments");
  redirect("/admin/departments");
}

export async function deleteDepartment(id: string): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  // Loans keep their borrower: a department that has borrowed assets stays for that history.
  const loans = await db.assetLoan.count({ where: { departmentId: id } });
  if (loans) return { error: `Assets have been lent to this department (${loans} loan${loans === 1 ? "" : "s"}), so it is kept for their history.` };
  try {
    await db.department.delete({ where: { id } });
  } catch (err) {
    return dbErrorToState(err);
  }
  await audit({ actorId: user.id, action: "delete", entityType: "Department", entityId: id });
  revalidatePath("/admin/departments");
  redirect("/admin/departments");
}
