"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { patchPermissionError } from "@/lib/requests/patch-permissions";
import { requestWhereFor } from "@/lib/requests/scope";
import { RequestError, updateRequest, type Actor } from "@/lib/requests/service";
import { restoreRequests, trashRequests } from "@/lib/requests/service-extras";

const BulkSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, { error: "Select at least one request." }).max(200),
  op: z.enum(["pickup", "assign_technician", "assign_group", "status", "trash", "restore"]),
  value: z.string().optional(),
});

/**
 * Bulk actions. Each request goes through the request service one by one, so rules,
 * SLA and notifications still run; failures are reported per request.
 */
export async function bulkAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = BulkSchema.safeParse({
    ids: formData.getAll("ids").map(String),
    op: formData.get("op"),
    value: formData.get("value") || undefined,
  });
  if (!parsed.success) return { error: z.flattenError(parsed.error).fieldErrors.ids?.[0] ?? "Choose an action." };
  const { ids, op, value } = parsed.data;
  const actor: Actor = { id: user.id, name: user.name, type: "user" };

  const action = op === "trash" || op === "restore" ? "delete" : op === "status" ? "edit" : "assign";
  const scope = requestWhereFor(user, action);
  if (!scope) return { error: "You do not have permission to do that." };
  const { isDeleted: _d, ...scopeAnyState } = scope;
  void _d;
  const allowed = await db.request.findMany({
    where: { AND: [op === "restore" ? scopeAnyState : scope, { id: { in: ids } }] },
    select: { id: true, number: true },
  });
  if (allowed.length === 0) return { error: "None of the selected requests can be changed by you." };

  if (op === "trash") {
    await trashRequests(allowed.map((r) => r.id), actor);
  } else if (op === "restore") {
    await restoreRequests(allowed.map((r) => r.id), actor);
  } else {
    if (op !== "pickup" && !value) return { error: "Choose a value." };
    const patch =
      op === "pickup"
        ? { technicianId: user.id }
        : op === "assign_technician"
          ? { technicianId: value === "none" ? null : value }
          : op === "assign_group"
            ? { groupId: value === "none" ? null : value }
            : { statusId: value };
    const failed: string[] = [];
    for (const r of allowed) {
      const denied = await patchPermissionError(user, r.id, patch);
      if (denied) {
        failed.push(`#${r.number}: ${denied}`);
        continue;
      }
      try {
        await updateRequest(r.id, patch, actor);
      } catch (err) {
        if (err instanceof RequestError) failed.push(`#${r.number}: ${Object.values(err.fieldErrors ?? {}).flat()[0] ?? err.message}`);
        else throw err;
      }
    }
    revalidatePath("/requests");
    const skipped = ids.length - allowed.length;
    if (failed.length) return { error: `${allowed.length - failed.length} updated. Not changed: ${failed.join("; ")}` };
    return { ok: true, message: `${allowed.length} request(s) updated${skipped ? `, ${skipped} skipped (no permission)` : ""}.` };
  }
  revalidatePath("/requests");
  return { ok: true, message: `${allowed.length} request(s) ${op === "trash" ? "moved to trash" : "restored"}.` };
}
