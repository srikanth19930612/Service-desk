// Phase 305/306: as in the reference, Pick up takes unassigned requests, problems, changes and
// releases only; one someone else already holds is given to another person with Assign. The record's
// row is locked before it is read, so of two people picking it up at once the second finds it taken.
import type { Prisma } from "@/generated/prisma/client";
import { pickedUpMessage } from "@/lib/requests/pick-up";

type Tx = Prisma.TransactionClient;

/** Locks the record's row for the rest of the transaction (call before reading who holds it). */
export async function lockForPickUp(tx: Tx, table: "Request" | "Problem" | "Change" | "Release", id: string): Promise<void> {
  if (table === "Request") await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR UPDATE`;
  else if (table === "Problem") await tx.$queryRaw`SELECT id FROM "Problem" WHERE id = ${id} FOR UPDATE`;
  else if (table === "Change") await tx.$queryRaw`SELECT id FROM "Change" WHERE id = ${id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM "Release" WHERE id = ${id} FOR UPDATE`;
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
