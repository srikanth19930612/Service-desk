"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { recordReview } from "@/lib/access/review-data";
import { requireAdmin } from "@/lib/auth/session";
import { parseForm, zCheckbox, type FormState } from "@/lib/form";

const ReviewSchema = z.object({
  note: z.string().trim().max(1000, { error: "Up to 1000 characters." }).optional(),
  confirm: zCheckbox,
});

/** Phase 417: Setup > Access review, "Record this review". */
export async function recordAccessReview(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const parsed = parseForm(ReviewSchema, formData);
  if (!parsed.ok) return parsed.state;
  if (!parsed.data.confirm) return { fieldErrors: { confirm: ["Tick the box once you have looked through the lists."] } };
  await recordReview({ id: admin.id, name: admin.name }, parsed.data.note ?? null);
  revalidatePath("/admin/access-review");
  revalidatePath("/admin/system-status");
  return { ok: true, message: "Review recorded." };
}