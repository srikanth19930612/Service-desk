// Bulk actions on the asset list. Ids come from the browser, so each is re-checked against the
// person's edit scope, and every change goes through updateAsset one asset at a time, so the
// assignment rules (disposed assets, loans) and field history still apply.
import * as z from "zod";
import { AssetNoticeBatch } from "./notices";
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";
import { assetWhereFor } from "./scope";
import { AssetError, requestAcknowledgements, updateAsset, type AssetActor, type AssetInput } from "./service";

export const MAX_BULK = 50;

export const BulkSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("assign"), userId: z.string().min(1, { error: "Choose who gets them." }) }),
  z.object({ op: z.literal("return") }),
  z.object({ op: z.literal("site"), siteId: z.string().nullable() }),
  z.object({ op: z.literal("department"), departmentId: z.string().nullable() }),
  z.object({ op: z.literal("state"), stateId: z.string().min(1, { error: "Choose a state." }) }),
]);
export type BulkInput = z.infer<typeof BulkSchema>;

export class BulkError extends Error {}

export async function bulkUpdateAssets(user: ScopedUser, rawIds: string[], input: BulkInput, actor: AssetActor) {
  const ids = [...new Set(rawIds)].slice(0, MAX_BULK);
  if (!ids.length) throw new BulkError("Select at least one asset.");
  const scope = assetWhereFor(user, "edit");
  if (!scope) throw new BulkError("You cannot change assets.");

  let patch: Partial<AssetInput>;
  switch (input.op) {
    case "assign": {
      const u = await db.user.findUnique({ where: { id: input.userId }, select: { isActive: true } });
      if (!u?.isActive) throw new BulkError("Choose an active person.");
      patch = { userId: input.userId };
      break;
    }
    case "return":
      patch = { userId: null };
      break;
    case "site":
      if (input.siteId && !(await db.site.findUnique({ where: { id: input.siteId }, select: { id: true } }))) throw new BulkError("That site no longer exists.");
      patch = { siteId: input.siteId };
      break;
    case "department":
      if (input.departmentId && !(await db.department.findUnique({ where: { id: input.departmentId }, select: { id: true } }))) throw new BulkError("That department no longer exists.");
      patch = { departmentId: input.departmentId };
      break;
    case "state":
      if (!(await db.assetState.findUnique({ where: { id: input.stateId }, select: { isActive: true } }))?.isActive) throw new BulkError("Choose an active state.");
      patch = { stateId: input.stateId };
      break;
  }

  const allowed = await db.asset.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true, tag: true, name: true }, orderBy: { tag: "asc" } });
  const done: { id: string; tag: string; name: string }[] = [];
  // One mail per person and rule for the whole batch.
  const notices = new AssetNoticeBatch(actor);
  const failed: { tag: string; reason: string }[] = [];
  for (const a of allowed) {
    try {
      // One confirmation email for the whole batch instead of one per asset.
      await updateAsset(a.id, patch, actor, undefined, { acknowledge: false, confirmLater: input.op === "assign", notices });
      done.push(a);
    } catch (err) {
      if (!(err instanceof AssetError)) throw err;
      failed.push({ tag: a.tag, reason: err.message });
    }
  }
  if (input.op === "assign" && done.length) await requestAcknowledgements(done, input.userId, actor);
  await notices.flush();
  return { done: done.length, failed, skipped: ids.length - allowed.length };
}

/** "12 assigned. AST-7: This asset is on loan…" */
export function bulkSummary(verb: string, r: { done: number; failed: { tag: string; reason: string }[]; skipped: number }) {
  const parts = [`${r.done} ${verb}.`];
  if (r.skipped) parts.push(`${r.skipped} not changed: you cannot edit them.`);
  for (const f of r.failed.slice(0, 5)) parts.push(`${f.tag}: ${f.reason}`);
  if (r.failed.length > 5) parts.push(`${r.failed.length - 5} more could not be changed.`);
  return parts.join(" ");
}
