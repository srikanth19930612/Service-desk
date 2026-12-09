"use server";

// Phase 345: Setup › Live chat.
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, zIdList, type FormState } from "@/lib/form";
import { saveSetting, SETTINGS } from "@/lib/settings";

export async function saveChatSettings(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  const raw = formToObject(formData);
  const [repIds, groupIds] = [zIdList.parse(raw.representativeIds), zIdList.parse(raw.groupIds)];
  // Only active technicians answer chats; only groups that exist route them.
  const [reps, groups] = await Promise.all([
    db.user.findMany({ where: { id: { in: repIds }, userType: "TECHNICIAN", isActive: true }, select: { id: true } }),
    db.technicianGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true } }),
  ]);
  const parsed = (SETTINGS.chat as z.ZodType).safeParse({
    enabled: formData.get("enabled") === "on",
    placement: String(formData.get("placement") ?? "docked"),
    representativeIds: reps.map((r) => r.id),
    groupIds: groups.map((g) => g.id),
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  const value = parsed.data as z.infer<typeof SETTINGS.chat>;
  if (value.enabled && !value.representativeIds.length) return { fieldErrors: { representativeIds: ["Choose at least one representative to turn chat on."] } };
  await saveSetting("chat", value);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.chat", changes: value });
  revalidatePath("/admin/chat-settings");
  revalidatePath("/portal", "layout");
  revalidatePath("/chats", "layout");
  return { ok: true, message: "Settings saved." };
}
