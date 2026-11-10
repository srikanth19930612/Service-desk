// Cost of logged time: minutes x the technician's hourly cost at the moment it is logged
// (a later change of rate does not rewrite old entries), plus any other charges.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

type Tx = Prisma.TransactionClient | typeof db;

export const labourCost = (minutes: number, rate: number | null) => Math.round(((minutes / 60) * (rate ?? 0)) * 100) / 100;

export async function rateOf(tx: Tx, userId: string): Promise<number | null> {
  const u = await tx.user.findUnique({ where: { id: userId }, select: { costPerHour: true } });
  return u?.costPerHour == null ? null : Number(u.costPerHour);
}

/** Total cost of a set of entries (labour plus other charges). */
export const totalCost = (rows: { cost: unknown; otherCharges: unknown }[]) => Math.round(rows.reduce((s, r) => s + Number(r.cost) + Number(r.otherCharges), 0) * 100) / 100;
