// Asset page actions from the reference's Actions menu: mark as loanable, email the user,
// and the asset's age.
import * as z from "zod";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { AssetError, type AssetActor } from "./service";

async function log(id: string, actor: AssetActor, action: string, detail?: string) {
  await db.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Asset", entityId: id, changes: detail ? { detail } : undefined } });
}

/** Marks an asset as one that can be lent out (or not). */
export async function setAssetLoanable(id: string, loanable: boolean, actor: AssetActor) {
  const a = await db.asset.findUnique({ where: { id }, select: { isDeleted: true, isLoanable: true } });
  if (!a || a.isDeleted) throw new AssetError("That asset no longer exists.");
  if (a.isLoanable === loanable) return;
  await db.asset.update({ where: { id }, data: { isLoanable: loanable } });
  await log(id, actor, loanable ? "asset.marked_loanable" : "asset.marked_not_loanable");
}

export const AssetEmailSchema = z.object({
  subject: z.string().trim().min(1, { error: "Enter a subject." }).max(250),
  message: z.string().trim().min(1, { error: "Enter a message." }).max(10_000),
});

/** Emails the person the asset is assigned to (Actions > Email user). */
export async function emailAssetUser(id: string, input: z.input<typeof AssetEmailSchema>, actor: AssetActor) {
  const r = AssetEmailSchema.safeParse(input);
  if (!r.success) throw new AssetError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const a = await db.asset.findUnique({ where: { id }, include: { user: { select: { email: true, name: true, isActive: true } } } });
  if (!a || a.isDeleted) throw new AssetError("That asset no longer exists.");
  if (!a.user?.isActive) throw new AssetError("The asset is not assigned to anyone who can receive email.");
  await db.$transaction(async (tx) => {
    await enqueueEmail(
      { to: [a.user!.email], subject: r.data.subject, text: `${r.data.message}\n\nAsset: ${a.tag} ${a.name}\n${appUrl()}/assets/${a.id}`, entityType: "Asset", entityId: a.id },
      tx,
    );
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "asset.user_emailed", entityType: "Asset", entityId: id, changes: { detail: `${a.user!.name}: ${r.data.subject}` } } });
  });
}

/** How old an asset is, from its purchase date (or when it was added). Pure. */
export function assetAge(since: Date, now = new Date()): string {
  let months = (now.getFullYear() - since.getFullYear()) * 12 + (now.getMonth() - since.getMonth());
  if (now.getDate() < since.getDate()) months--;
  if (months < 1) {
    const days = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 86_400_000));
    return days === 1 ? "1 day" : `${days} days`;
  }
  const y = Math.floor(months / 12);
  const m = months % 12;
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? "" : "s"}` : "");
  return [part(y, "year"), part(m, "month")].filter(Boolean).join(" ");
}
