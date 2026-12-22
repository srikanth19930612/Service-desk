// Phase 305/306: as in the reference, Pick up takes unassigned requests, problems, changes and
// releases only; one someone else already holds is given to another person with Assign. The record's
// row is locked before it is read, so of two people picking it up at once the second finds it taken.
// Phase 398: so do every edit of a problem, change or release and their stage notes (requests: Phase 397).
import type { Prisma } from "@/generated/prisma/client";
import { pickedUpMessage } from "@/lib/requests/pick-up";

type Tx = Prisma.TransactionClient;

/**
 * Locks the record's row for the rest of the transaction: call it first, before the save reads the
 * record. Of two saves at the same moment the second then waits and reads what the first left, and the
 * check for changes made since the page was drawn sees the first. NO KEY UPDATE is the lock the update
 * takes anyway: a plain FOR UPDATE would also wait for a note, task or file being added to the record,
 * and two of those could then wait for each other.
 */
export async function lockRecord(tx: Tx, table: "Problem" | "Change" | "Release", id: string): Promise<void> {
  if (table === "Problem") await tx.$queryRaw`SELECT id FROM "Problem" WHERE id = ${id} FOR NO KEY UPDATE`;
  else if (table === "Change") await tx.$queryRaw`SELECT id FROM "Change" WHERE id = ${id} FOR NO KEY UPDATE`;
  else await tx.$queryRaw`SELECT id FROM "Release" WHERE id = ${id} FOR NO KEY UPDATE`;
}

/**
 * The refusal when the record is held by someone other than the person picking it up (null when it is
 * free or already theirs).
 */
export async function pickUpRefusal(tx: Tx, holderId: string | null | undefined, actorId: string | null): Promise<string | null> {
  if (!holderId || holderId === actorId) return null;
  const holder = await tx.user.findUnique({ where: { id: holderId }, select: { name: true } });
  return pickedUpMessage(holder?.name ?? "someone else");
}
