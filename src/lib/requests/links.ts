// Parent and child requests (the reference's "Linked Requests"). One level: a parent has
// children, a child has one parent and no children. Linking under a child links under its
// parent instead; a request that moves takes its own children with it, and a child of
// another parent moves to the new one (as the reference does). The requests involved are
// locked in id order first, so two links at once cannot build a second level.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { formatRef } from "./ref";
import { RequestError, type Actor } from "./service";

type Tx = Prisma.TransactionClient;

async function lock(tx: Tx, ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  if (sorted.length) await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ANY(${sorted}::text[]) ORDER BY id FOR UPDATE`;
}

/** The request's parent, or the request itself when it has none. */
async function rootOf(tx: Tx, id: string) {
  return (await tx.requestLink.findUnique({ where: { fromId: id }, select: { toId: true } }))?.toId ?? id;
}

/**
 * Links `childIds` under `parentId` (or under its parent, when it is a child). With `strict`,
 * a parent that is itself a child is refused instead (the request page's Attach).
 */
export async function linkChildren(parentId: string, childIds: string[], comment: string | null, actor: Actor, options: { strict?: boolean; tx?: Tx } = {}) {
  const run = async (tx: Tx) => {
    const wanted = [...new Set(childIds)].filter((id) => id !== parentId);
    if (!wanted.length) throw new RequestError("Pick the requests to link.", { number: ["Pick a different request."] });
    const current = await tx.requestLink.findMany({ where: { fromId: { in: [parentId, ...wanted] } }, select: { toId: true } });
    await lock(tx, [parentId, ...wanted, ...current.map((l) => l.toId)]);

    const rootId = await rootOf(tx, parentId);
    const settings = await getSetting("requests", tx);
    const ref = (r: { kind: "INCIDENT" | "SERVICE_REQUEST"; number: number }) => formatRef(r, settings);
    const root = await tx.request.findUniqueOrThrow({ where: { id: rootId }, select: { id: true, number: true, kind: true, isDeleted: true } });
    if (rootId !== parentId && options.strict) throw new RequestError(`This request is linked to ${ref(root)}. Attach requests there instead.`);
    if (root.isDeleted) throw new RequestError("That request is in the trash.");
    const children = await tx.request.findMany({ where: { id: { in: wanted.filter((id) => id !== rootId) }, isDeleted: false }, select: { id: true, number: true, kind: true } });
    if (!children.length) throw new RequestError("Pick requests other than the parent.", { number: ["Pick a different request."] });
    const note = comment?.trim().slice(0, 1000) || null;

    let linked = 0;
    for (const c of children) {
      const was = await tx.requestLink.findUnique({ where: { fromId: c.id }, include: { to: { select: { number: true, kind: true } } } });
      if (was?.toId === rootId) continue;
      if (was) await tx.requestLink.delete({ where: { fromId: c.id } });
      // A parent that becomes a child brings its children along.
      const along = await tx.request.findMany({ where: { parentLink: { is: { toId: c.id } } }, select: { id: true, number: true, kind: true } });
      await tx.requestLink.updateMany({ where: { toId: c.id }, data: { toId: rootId } });
      for (const g of along) {
        const moved = `${ref(g)} linked to ${ref(root)} (was under ${ref(c)})`;
        await recordHistory(tx, g.id, actor, "request.linked", { title: moved });
        await recordHistory(tx, rootId, actor, "request.linked", { title: moved });
      }
      await tx.requestLink.create({ data: { fromId: c.id, toId: rootId, comment: note } });
      const title = `${ref(c)} linked to ${ref(root)}${note ? ` · ${note}` : ""}`;
      await recordHistory(tx, c.id, actor, "request.linked", { title: was ? `${title} (was under ${ref(was.to)})` : title });
      await recordHistory(tx, rootId, actor, "request.linked", { title });
      linked++;
    }
    return { parent: root, linked };
  };
  return options.tx ? run(options.tx) : db.$transaction(run);
}

/** Detaches a child from its parent. */
export async function unlinkChild(childId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const link = await tx.requestLink.findUnique({ where: { fromId: childId } });
    if (!link) return;
    await lock(tx, [childId, link.toId]);
    const pair = await tx.request.findMany({ where: { id: { in: [childId, link.toId] } }, select: { id: true, number: true, kind: true } });
    const settings = await getSetting("requests", tx);
    const [child, parent] = [childId, link.toId].map((id) => pair.find((r) => r.id === id)!);
    const removed = await tx.requestLink.deleteMany({ where: { fromId: childId, toId: link.toId } });
    if (!removed.count) return;
    const title = `${formatRef(child, settings)} detached from ${formatRef(parent, settings)}`;
    await recordHistory(tx, childId, actor, "request.unlinked", { title });
    await recordHistory(tx, link.toId, actor, "request.unlinked", { title });
  });
}
