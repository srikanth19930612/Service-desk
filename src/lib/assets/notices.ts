// The asset rules of Setup > Notification rules > Asset that follow a change to one asset or
// several: assigned, taken back, added to or removed from a department, received or not,
// prohibited software found. A batch gathers what one operation (a form save, a bulk update,
// an import) sets off and sends one email per person and rule, listing the assets.
//
// Nobody hears of their own action. Technicians get console links; anyone else the portal.
// Lending and returning a loan change the asset's user directly and have their own rules
// (./loans), so they set off none of these.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { pickedTechnicianEmails } from "@/lib/requests/notify";

type Tx = Prisma.TransactionClient | typeof db;
type Asset = { id: string; tag: string; name: string };
export type AssetEvent = "asset.assigned.notice" | "asset.unassigned.user" | "asset.department.added" | "asset.department.removed";
type Notice = { event: AssetEvent; userId: string; asset: Asset; department?: string };

const line = (a: Asset) => `${a.tag} ${a.name}`;

export class AssetNoticeBatch {
  private notices: Notice[] = [];
  constructor(private actor: { id: string | null; name: string }) {}

  add(event: AssetEvent, userId: string | null | undefined, asset: Asset, department?: string) {
    if (userId && userId !== this.actor.id) this.notices.push({ event, userId, asset, department });
  }

  /** One email per person, rule and department. */
  async flush(tx: Tx = db) {
    const groups = new Map<string, Notice[]>();
    for (const n of this.notices) {
      const key = `${n.event}|${n.userId}|${n.department ?? ""}`;
      groups.set(key, [...(groups.get(key) ?? []), n]);
    }
    this.notices = [];
    for (const list of groups.values()) {
      const { event, userId, department } = list[0];
      const u = await tx.user.findUnique({ where: { id: userId }, select: { name: true, email: true, isActive: true, userType: true } });
      if (!u?.isActive) continue;
      const assets = [...new Map(list.map((n) => [n.asset.id, n.asset])).values()];
      const url = u.userType === "TECHNICIAN" ? (assets.length === 1 ? `${appUrl()}/assets/${assets[0].id}` : `${appUrl()}/assets`) : `${appUrl()}/portal/assets`;
      await notifyEvent(
        tx,
        event,
        { "asset.list": assets.map(line).join("\n"), "user.name": u.name, "department.name": department ?? "", "actor.name": this.actor.name },
        [u.email],
        { entityType: "Asset", entityId: assets[0].id, link: { label: assets.length === 1 ? "Open the asset" : "Open assets", url } },
      );
    }
  }
}

/** The department's head, for the department rules. */
export async function departmentHead(tx: Tx, departmentId: string | null | undefined) {
  if (!departmentId) return null;
  return tx.department.findUnique({ where: { id: departmentId }, select: { name: true, headId: true } });
}

/** The person the asset went to answered: the technicians picked on the rule hear. */
export async function notifyAcknowledgement(tx: Tx, asset: Asset, user: { id: string; name: string }, accepted: boolean, comment: string | null) {
  const event = accepted ? "asset.ack.accepted" : "asset.ack.rejected";
  const to = await pickedTechnicianEmails(tx, event, user.id);
  await notifyEvent(
    tx,
    event,
    { "asset.tag": asset.tag, "asset.name": asset.name, "user.name": user.name, "comment.body": comment ?? "" },
    to,
    { entityType: "Asset", entityId: asset.id, link: { label: "Open the asset", url: `${appUrl()}/assets/${asset.id}` } },
  );
}

/** Prohibited software newly found on a machine: the picked technicians and the machine's user. */
export async function notifyProhibited(tx: Tx, asset: Asset & { userId: string | null }, software: string[], actorId: string | null) {
  const user = asset.userId ? await tx.user.findUnique({ where: { id: asset.userId }, select: { id: true, name: true, email: true, isActive: true } }) : null;
  const values = { "asset.tag": asset.tag, "asset.name": asset.name, "software.list": software.join(", "), "user.name": user?.name ?? "nobody" };
  await notifyEvent(tx, "asset.prohibited.picked", values, await pickedTechnicianEmails(tx, "asset.prohibited.picked", actorId), {
    entityType: "Asset",
    entityId: asset.id,
    link: { label: "Open the asset", url: `${appUrl()}/assets/${asset.id}` },
  });
  if (user?.isActive && user.id !== actorId) {
    await notifyEvent(tx, "asset.prohibited.user", values, [user.email], { entityType: "Asset", entityId: asset.id });
  }
}
