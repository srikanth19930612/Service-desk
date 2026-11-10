// A contract's relations, as on the reference's contract tabs: its parent and child
// contracts (Contract Relationship), the purchase orders associated with it (Associations >
// Purchase Orders) and its chain of renewals (Renewals).
//
// Callers check the person may edit the contract (and, for a purchase order, see it).
import { db } from "@/lib/db";
import { purchaseRef } from "@/lib/purchases/service";
import { checkParent, ContractError, contractRef, type Actor } from "./service";

const audit = (contractId: string, actor: Actor, action: string, detail: string) =>
  db.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Contract", entityId: contractId, changes: { detail } } });

/**
 * Makes `parentId` the contract's parent (null: none). A contract cannot be its own parent
 * or a parent of one of its ancestors; the whole chain above the new parent is checked.
 */
export async function setParent(id: string, parentId: string | null, actor: Actor) {
  const c = await db.contract.findFirst({ where: { id, isDeleted: false }, select: { id: true, number: true, parentId: true } });
  if (!c) throw new ContractError("That contract no longer exists.");
  if (parentId) await checkParent(id, parentId);
  if (c.parentId === parentId) return;
  await db.contract.update({ where: { id }, data: { parentId } });
  const parent = parentId ? await db.contract.findUnique({ where: { id: parentId }, select: { number: true } }) : null;
  await audit(id, actor, parentId ? "contract.parent_set" : "contract.parent_removed", parent ? await contractRef(parent.number) : "");
  // 2. Both parents' histories: the one it left and the one it joined.
  if (c.parentId) await audit(c.parentId, actor, "contract.child_removed", await contractRef(c.number));
  if (parentId) await audit(parentId, actor, "contract.child_added", await contractRef(c.number));
}

/** Associates or dissociates a purchase order with the contract. */
export async function linkPurchaseOrder(id: string, purchaseOrderId: string, link: boolean, actor: Actor) {
  const po = await db.purchaseOrder.findUnique({ where: { id: purchaseOrderId }, select: { number: true } });
  if (!po) throw new ContractError("No purchase order with that number.", { purchaseOrder: ["No purchase order with that number."] });
  if (link) {
    const created = await db.contractPurchaseOrder.createMany({ data: [{ contractId: id, purchaseOrderId }], skipDuplicates: true });
    if (created.count) await audit(id, actor, "contract.po_linked", await purchaseRef(po.number));
  } else {
    const removed = await db.contractPurchaseOrder.deleteMany({ where: { contractId: id, purchaseOrderId } });
    if (removed.count) await audit(id, actor, "contract.po_unlinked", await purchaseRef(po.number));
  }
}

/** The contract's renewals, oldest first: the contracts it was renewed from and into. */
export async function renewalChain(id: string) {
  const select = { id: true, number: true, name: true, startDate: true, endDate: true, value: true, createdAt: true, isDeleted: true, renewedFromId: true, createdById: true } as const;
  type Row = { id: string; number: number; name: string; startDate: Date; endDate: Date | null; value: unknown; createdAt: Date; isDeleted: boolean; renewedFromId: string | null; createdById: string | null };
  // Back to the first contract of the chain, then forward through its renewals.
  let first = (await db.contract.findUnique({ where: { id }, select })) as Row | null;
  for (let hops = 0; first?.renewedFromId && hops < 100; hops++) first = (await db.contract.findUnique({ where: { id: first.renewedFromId }, select })) as Row | null;
  const chain: Row[] = [];
  for (let at = first, hops = 0; at && hops < 100; hops++) {
    chain.push(at);
    at = (await db.contract.findFirst({ where: { renewedFromId: at.id }, select })) as Row | null;
  }
  // Who renewed: whoever created the renewal (nobody for the automatic ones).
  const ids = [...new Set(chain.map((r) => r.createdById).filter((x): x is string => Boolean(x)))];
  const names = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return chain.filter((r) => !r.isDeleted).map((r) => ({ ...r, renewedBy: r.renewedFromId ? (r.createdById ? (names.get(r.createdById) ?? "—") : "Automatically") : null }));
}
