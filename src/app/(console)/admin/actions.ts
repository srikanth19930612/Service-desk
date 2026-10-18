"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { removeSampleData } from "@/lib/sample-data";

/** Setup > Remove sample data: takes out everything the sample seed loaded. */
export async function removeSampleDataAction(): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const result = await removeSampleData();
  await audit({ actorId: admin.id, action: "delete", entityType: "SampleData", entityId: "sample", changes: result });
  revalidatePath("/", "layout");
  return { ok: true, message: `Sample data removed (${result.removed} records${result.deactivated ? `, ${result.deactivated} people deactivated` : ""}).` };
}
