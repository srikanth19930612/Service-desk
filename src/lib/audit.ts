import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

type Tx = Prisma.TransactionClient | typeof db;

/** Records one mutation. Pass the transaction client when inside a transaction. */
export async function audit(
  entry: {
    actorId?: string | null;
    actorType?: "user" | "system";
    action: string;
    entityType: string;
    entityId?: string | null;
    changes?: Prisma.InputJsonValue;
    ipAddress?: string | null;
  },
  tx: Tx = db,
) {
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      actorType: entry.actorType ?? "user",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      changes: entry.changes,
      ipAddress: entry.ipAddress ?? null,
    },
  });
}
