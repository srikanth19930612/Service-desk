"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { CurrencyError, CurrencySchema, deleteCurrency, saveCurrency } from "@/lib/currencies";
import { parseForm, type FormState } from "@/lib/form";

export async function saveCurrencyAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  const parsed = parseForm(CurrencySchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await saveCurrency(id, parsed.data, admin.id);
  } catch (err) {
    if (err instanceof CurrencyError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/currencies");
  return { ok: true, message: id ? "Exchange rate saved." : "Currency added." };
}

export async function deleteCurrencyAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  await deleteCurrency(id, admin.id);
  revalidatePath("/admin/currencies");
  return { ok: true };
}
