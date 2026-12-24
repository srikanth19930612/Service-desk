"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { emptyTabs, withUnderMore } from "@/lib/nav-empty";
import { navLayoutFromForm, parseNavLayout } from "@/lib/nav-tabs";
import { getSetting, saveSetting } from "@/lib/settings";

export async function saveOrgTabs(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  const layout = navLayoutFromForm(formData);
  await saveSetting("navigation", layout);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.navigation", changes: layout });
  revalidatePath("/", "layout");
  return { ok: true, message: "Tabs saved." };
}

/** Phase 425: puts the tabs of modules that hold no records under More, for everyone who follows the organisation's tabs. Worked out again here, not taken from the page. */
export async function foldEmptyTabs(): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  const current = parseNavLayout(await getSetting("navigation"));
  const empty = await emptyTabs(current);
  if (!empty.length) return { ok: true, message: "Nothing to move: every module left in the menu holds records." };
  const layout = withUnderMore(current, empty.map((t) => t.href));
  await saveSetting("navigation", layout);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.navigation", changes: { ...layout, movedUnderMore: empty.map((t) => t.label) } });
  revalidatePath("/", "layout");
  return { ok: true, message: `Moved under More: ${empty.map((t) => t.label).join(", ")}.` };
}
