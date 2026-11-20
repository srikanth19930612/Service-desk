// Phase 255: the reference's Maintenance Management > Configuration > Maintenance ID Settings: each
// kind's ID prefix and "ID Starts From", the number its next schedule gets. Numbers only move
// forward, as request numbers do (Phase 250), so no two schedules of a kind share one.
import type { MaintenanceKind } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { nextFromSequence, nextNumberError } from "@/lib/requests/request-numbering";

/** Each kind's own number sequence (fixed names, never user input). */
export const NUMBER_SEQUENCE: Record<MaintenanceKind, string> = { REQUEST: "maintenance_request_number_seq", CHANGE: "maintenance_change_number_seq", TASK: "maintenance_task_number_seq" };
const LOCK: Record<MaintenanceKind, number> = { REQUEST: 255001, CHANGE: 255002, TASK: 255003 };

type Reader = Pick<typeof db, "$queryRawUnsafe">;

// One query after the other: inside a transaction both share its single connection.
async function state(tx: Reader, kind: MaintenanceKind) {
  const [seq] = await tx.$queryRawUnsafe<{ last_value: bigint; is_called: boolean }[]>(`SELECT last_value, is_called FROM ${NUMBER_SEQUENCE[kind]}`);
  const [{ max }] = await tx.$queryRawUnsafe<{ max: number | null }[]>(`SELECT MAX("number") AS max FROM "MaintenanceSchedule" WHERE "kind" = $1::"MaintenanceKind"`, kind);
  return { next: nextFromSequence(seq.last_value, seq.is_called), highestUsed: max ?? 0 };
}

/** The number each kind's next schedule gets, and the highest it has used. */
export async function maintenanceNumbering() {
  const out = {} as Record<MaintenanceKind, { next: number; highestUsed: number }>;
  for (const kind of ["REQUEST", "CHANGE", "TASK"] as const) out[kind] = await state(db, kind);
  return out;
}

/** Sets the number a kind's next schedule gets: only forward; the number already next is left alone. */
export async function setNextMaintenanceNumber(kind: MaintenanceKind, raw: string): Promise<{ ok: true; next: number } | { error: string }> {
  return db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${LOCK[kind]})`);
    const now = await state(tx, kind);
    const error = nextNumberError(raw, now.next, now.highestUsed);
    if (error) return { error };
    const n = Number(raw.trim());
    if (n !== now.next) await tx.$queryRawUnsafe(`SELECT setval('${NUMBER_SEQUENCE[kind]}', $1::bigint, false)`, n);
    return { ok: true as const, next: n };
  });
}
