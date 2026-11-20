// Phase 250: the request number sequence (request_number_seq), read and moved forward.
import { db } from "@/lib/db";
import { nextFromSequence, nextNumberError } from "./request-numbering";

type Reader = Pick<typeof db, "$queryRaw">;

// One query after the other: inside a transaction both share its single connection.
async function state(tx: Reader) {
  const [seq] = await tx.$queryRaw<{ last_value: bigint; is_called: boolean }[]>`SELECT last_value, is_called FROM request_number_seq`;
  const [{ max }] = await tx.$queryRaw<{ max: number | null }[]>`SELECT MAX(number) AS max FROM "Request"`;
  return { next: nextFromSequence(seq.last_value, seq.is_called), highestUsed: max ?? 0 };
}

/** The number the next request will get, and the highest number any request (trashed ones too) holds. */
export const requestNumbering = () => state(db);

/**
 * Sets the number the next request gets: only forward (not below the next number, nor at or below a
 * used one), so a request raised meanwhile never shares a number with a later one. The number that
 * already comes next is left alone: moving the sequence onto it could hand out again a number a request
 * being raised at that moment has just taken. A request raised at the very moment the sequence moves
 * further ahead can still meet a number taken in between; its save then fails and a retry gets the next.
 */
export async function setNextRequestNumber(raw: string): Promise<{ ok: true; next: number } | { error: string }> {
  return db.$transaction(async (tx) => {
    // Two admins changing it at once take turns.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(250250)`;
    const now = await state(tx);
    const error = nextNumberError(raw, now.next, now.highestUsed);
    if (error) return { error };
    const n = Number(raw.trim());
    if (n !== now.next) await tx.$queryRaw`SELECT setval('request_number_seq', ${n}::bigint, false)`;
    return { ok: true as const, next: n };
  });
}
