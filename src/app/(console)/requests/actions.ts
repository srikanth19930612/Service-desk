"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { patchPermissionError } from "@/lib/requests/patch-permissions";
import { requestWhereFor } from "@/lib/requests/scope";
import { RequestError, updateRequest, type Actor } from "@/lib/requests/service";
import { mergeRequests, restoreRequests, trashRequests } from "@/lib/requests/service-extras";
import { linkChildren } from "@/lib/requests/links";

/** Fields "Edit" can set on many requests at once. */
const BULK_FIELDS = ["priorityId", "categoryId", "siteId", "requestTypeId", "levelId", "modeId", "impactId", "urgencyId"] as const;

const BulkSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, { error: "Select at least one request." }).max(200),
  op: z.enum(["pickup", "assign", "assign_technician", "assign_group", "status", "trash", "restore", "edit_field", "close", "merge", "link"]),
  technicianId: z.string().optional(),
  groupId: z.string().optional(),
  value: z.string().optional(),
  field: z.enum(BULK_FIELDS).optional(),
  closureCodeId: z.string().optional(),
  comments: z.string().max(5000).optional(),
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
    field: formData.get("field") || undefined,
    closureCodeId: formData.get("closureCodeId") || undefined,
    comments: formData.get("comments") || undefined,
    technicianId: formData.get("technicianId") || undefined,
    groupId: formData.get("groupId") || undefined,
  });
  if (!parsed.success) return { error: z.flattenError(parsed.error).fieldErrors.ids?.[0] ?? "Choose an action." };
  const { ids, op, value, field, closureCodeId, comments, technicianId, groupId } = parsed.data;
  const actor: Actor = { id: user.id, name: user.name, type: "user" };

  const action = op === "trash" || op === "restore" ? "delete" : op === "status" || op === "edit_field" || op === "merge" || op === "link" ? "edit" : op === "close" ? "close" : "assign";
  const scope = requestWhereFor(user, action);
  if (!scope) return { error: "You do not have permission to do that." };
  const { isDeleted: _d, ...scopeAnyState } = scope;
  void _d;
  const allowed = await db.request.findMany({
    where: { AND: [op === "restore" ? scopeAnyState : scope, { id: { in: ids } }] },
    select: { id: true, number: true },
  });
  if (allowed.length === 0) return { error: "None of the selected requests can be changed by you." };

  if (op === "merge" || op === "link") {
    if (allowed.length < 2) return { error: `Select at least two requests to ${op}.` };
    // The oldest selected request (lowest number) is the one the others join; for links, its
    // parent when it is a child (and a selected parent brings its own children along).
    const [first, ...others] = [...allowed].sort((a, b) => a.number - b.number);
    try {
      if (op === "merge") {
        await mergeRequests(first.id, others.map((o) => o.id), actor);
        revalidatePath("/requests");
        return { ok: true, message: `${others.length} request(s) merged into #${first.number}.` };
      }
      const { parent, linked } = await linkChildren(first.id, others.map((o) => o.id), comments?.trim() || null, actor);
      revalidatePath("/requests");
      return { ok: true, message: `${linked} request(s) linked to #${parent.number}.` };
    } catch (err) {
      if (err instanceof RequestError) return { error: err.message };
      throw err;
    }
  }
  if (op === "trash") {
    const { trashed, refused } = await trashRequests(allowed.map((r) => r.id), actor);
    if (refused.length) {
      revalidatePath("/requests");
      // Business rules kept these; say which and why.
      const why = refused.map((r) => `#${r.number}: ${r.message}`).join(" ");
      return { error: `${trashed.length} deleted; ${refused.length} kept by business rules. ${why}` };
    }
  } else if (op === "restore") {
    await restoreRequests(allowed.map((r) => r.id), actor);
  } else {
    if (op === "assign" && !technicianId && !groupId) return { error: "Choose a technician or a group." };
    if (op !== "pickup" && op !== "close" && op !== "assign" && !value) return { error: "Choose a value." };
    if (op === "edit_field" && !field) return { error: "Choose a field." };
    const closed = op === "close" ? await db.status.findUnique({ where: { systemKey: "closed" }, select: { id: true } }) : null;
    const patch =
      op === "pickup"
        ? { technicianId: user.id }
        : op === "assign"
          ? { ...(technicianId ? { technicianId: technicianId === "none" ? null : technicianId } : {}), ...(groupId ? { groupId: groupId === "none" ? null : groupId } : {}) }
        : op === "assign_technician"
          ? { technicianId: value === "none" ? null : value }
          : op === "assign_group"
            ? { groupId: value === "none" ? null : value }
            : op === "close"
              ? { statusId: closed?.id, closureCodeId: closureCodeId || null, ...(comments?.trim() ? { closureComments: comments.trim() } : {}) }
              : op === "edit_field"
                ? // A new category clears the sub category and item, which belong to the old one.
                  { [field!]: value === "none" ? null : value, ...(field === "categoryId" ? { subCategoryId: null, itemId: null } : {}) }
                : { statusId: value };
    const failed: string[] = [];
    for (const r of allowed) {
      const denied = await patchPermissionError(user, r.id, patch);
      if (denied) {
        failed.push(`#${r.number}: ${denied}`);
        continue;
      }
      try {
        // Phase 305: Pick up takes the unassigned ones; one with another technician is reported, not taken.
        await updateRequest(r.id, patch, actor, { acknowledged: formData.get("acknowledged") === "on", pickUp: op === "pickup" });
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
