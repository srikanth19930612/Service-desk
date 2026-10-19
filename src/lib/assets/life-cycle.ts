// Asset life cycles: which state changes an asset may make and who may make them (Setup > Life
// cycles > Asset). A cycle applies to the product types it names (none named: every type); the
// first active cycle by name that applies to an asset's product type governs it. Only explicit
// state changes by a person are checked (the asset form and bulk "modify state"); the built-in
// flows that move a state themselves (assigning, loans, returns, disposal) and imports are not.
import type { Prisma } from "@/generated/prisma/client";
import { allowedTargets, checkMove, moverOf, type MoveCheck, type Transition } from "@/lib/requests/life-cycle";

type Tx = Prisma.TransactionClient;

/** The life cycle that governs assets of this product type, with its moves. */
export async function assetCycleFor(tx: Tx, productTypeId: string | null | undefined) {
  if (!productTypeId) return null;
  const cycles = await tx.assetLifeCycle.findMany({
    where: { isActive: true, OR: [{ productTypeIds: { isEmpty: true } }, { productTypeIds: { has: productTypeId } }] },
    orderBy: { name: "asc" },
    include: { transitions: { orderBy: { sortOrder: "asc" } } },
  });
  // A cycle naming the type wins over one that applies to every type.
  const cycle = cycles.find((c) => c.productTypeIds.includes(productTypeId)) ?? cycles[0];
  if (!cycle) return null;
  const moves: (Transition & { label: string | null })[] = cycle.transitions.map((t) => ({
    fromStatusId: t.fromStateId,
    toStatusId: t.toStateId,
    requiredFields: [],
    groupIds: t.groupIds,
    onlyAssignee: false,
    label: t.label,
  }));
  return { id: cycle.id, name: cycle.name, moves };
}

/** Checks a state change a person asked for on one asset. */
export async function checkAssetMove(tx: Tx, asset: { stateId: string; productTypeId: string | null }, toStateId: string, actorId: string | null): Promise<MoveCheck> {
  if (asset.stateId === toStateId) return { ok: true };
  const cycle = await assetCycleFor(tx, asset.productTypeId);
  if (!cycle) return { ok: true };
  const check = checkMove(cycle.moves, asset.stateId, toStateId, await moverOf(tx, actorId), {}, {});
  if (!check.ok) return { ...check, message: `${check.message.replace("status", "state")} (life cycle "${cycle.name}")`, errors: { stateId: [check.message.replace("status", "state")] } };
  return check;
}

/** The states this person may move an asset to (null: any state). */
export async function allowedAssetStates(tx: Tx, asset: { stateId: string; productTypeId: string | null }, userId: string) {
  const cycle = await assetCycleFor(tx, asset.productTypeId);
  if (!cycle) return null;
  return allowedTargets(cycle.moves, asset.stateId, await moverOf(tx, userId), null);
}
