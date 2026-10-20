"use server";

// Setup > Solution configuration. Its own action: the reference's "Do not ..." switches are
// stored the other way round, and the starting ID moves the number sequence.
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { getSetting, saveSetting, SETTINGS } from "@/lib/settings";
import { setSolutionStart } from "@/lib/solutions/service";

export async function saveSolutionConfig(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  const on = (name: string) => formData.get(name) === "on";
  const start = Number(formData.get("startNumber"));
  if (!Number.isSafeInteger(start) || start < 1 || start > 2_000_000_000) return { fieldErrors: { startNumber: ["A whole number from 1."] } };
  const current = await getSetting("solutions");
  const parsed = (SETTINGS.solutions as z.ZodType).safeParse({
    ...current,
    prefix: String(formData.get("prefix") ?? ""),
    approveOwn: on("approveOwn"),
    approvedOnlySuggestions: on("approvedOnlySuggestions"),
    suggestOnRequestForm: !on("hideSuggestions"),
    requesterComments: !on("noRequesterComments"),
    portalSearch: !on("hideFromRequesters"),
    versioning: on("versioning"),
    requireApproval: on("requireApproval"),
    reviewMonths: Number(formData.get("reviewMonths") ?? current.reviewMonths),
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  await saveSetting("solutions", parsed.data as never);
  const next = await setSolutionStart(start);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.solutions", changes: { ...(parsed.data as object), nextNumber: next } });
  revalidatePath("/admin/solution-settings");
  revalidatePath("/solutions", "layout");
  revalidatePath("/portal", "layout");
  return { ok: true, message: next > start ? `Settings saved. Numbers already go up to ${next - 1}, so the next solution is ${next}.` : "Settings saved." };
}
