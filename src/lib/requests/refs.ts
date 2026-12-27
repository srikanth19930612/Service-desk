// Phase 509: a request by its reference ("SR-35"), as the lists and its own page call it, for the
// places that know its number alone (a chat, a history entry). They wrote "request #35".
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { formatRef } from "./ref";

/** The references of the requests with these numbers; one that is gone keeps its bare number ("#35"). */
export async function requestRefs(numbers: readonly number[], tx: Prisma.TransactionClient | typeof db = db): Promise<(number: number) => string> {
  const wanted = [...new Set(numbers)];
  if (!wanted.length) return (number) => `#${number}`;
  const [rows, settings] = await Promise.all([tx.request.findMany({ where: { number: { in: wanted } }, select: { number: true, kind: true } }), getSetting("requests")]);
  const refs = new Map(rows.map((r) => [r.number, formatRef(r, settings)]));
  return (number) => refs.get(number) ?? `#${number}`;
}

export const requestRef = async (number: number, tx?: Prisma.TransactionClient | typeof db) => (await requestRefs([number], tx))(number);