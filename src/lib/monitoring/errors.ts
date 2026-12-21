// Phase 396: unexpected errors of the web server and the worker, kept in the desk (AppError) for
// Setup > System status. One row per error, however often it happens. Nothing leaves the server, and
// what a person typed or looked at is kept out: no address with its query, no headers, no form
// values, no mail addresses.
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export type ErrorPlace = { source: "web" | "worker"; place: string; kind?: string | null };

const HOUR = 3_600_000;
/** Writes a minute from one process: an error on every request must not become a write on every request. */
export const WRITES_PER_MINUTE = 30;
/** The database is often what failed: recording gives up after this rather than hold the answer. */
const GIVE_UP_MS = 3000;

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** Things that are no fault of the desk: Next's own signals, a visitor who left, a tab opened before an upgrade. Pure. */
export function isNoise(err: unknown): boolean {
  const e = (err ?? {}) as { name?: unknown; message?: unknown; digest?: unknown; code?: unknown };
  if (/^(NEXT_|BAILOUT_)/.test(text(e.digest))) return true;
  if (text(e.name) === "AbortError" || ["EPIPE", "ABORT_ERR"].includes(text(e.code))) return true;
  return /^aborted$|Failed to find Server Action|The render was aborted/i.test(text(e.message));
}

/** An error as it is kept. A database error's own text shows the query with its values: only its last line is kept. Pure. */
export function describeError(err: unknown): { name: string; message: string; stack: string | null; digest: string | null } {
  const e = (err ?? {}) as { name?: unknown; message?: unknown; stack?: unknown; digest?: unknown };
  const name = text(e.name).slice(0, 100) || "Error";
  let message = err instanceof Error || text(e.message) ? text(e.message) : String(err);
  if (name.startsWith("PrismaClient"))
    message =
      message
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .at(-1) ?? name;
  message =
    message
      .replace(/[^\s<>"'(),;:]+@[^\s<>"'(),;:]+/g, "(address)")
      .replace(/\?[^\s"']+/g, "?…")
      .trim()
      .slice(0, 500) || name;
  // Only where it happened: the first lines of a stack repeat the message, with the values left out above.
  const frames = text(e.stack)
    .split("\n")
    .filter((l) => /^\s+at /.test(l))
    .slice(0, 20)
    .join("\n")
    .slice(0, 4000);
  return { name, message, stack: frames || null, digest: text(e.digest).slice(0, 100) || null };
}

/** The same error has the same print, whatever number or id its message carries. Pure. */
export function errorPrint(where: ErrorPlace, d: { name: string; message: string }): string {
  const shape = d.message.replace(/[0-9a-f]{8,}|\bc[a-z0-9]{20,}|\d+/gi, "#");
  return createHash("sha256").update([where.source, where.place, d.name, shape].join("\n")).digest("hex");
}

let minute = 0;
let writes = 0;
/** Whether another write fits in this minute. */
function room(now: Date) {
  const m = Math.floor(now.getTime() / 60_000);
  if (m !== minute) [minute, writes] = [m, 0];
  return ++writes <= WRITES_PER_MINUTE;
}

async function write(where: ErrorPlace, err: unknown, now: Date) {
  const d = describeError(err);
  const fingerprint = errorPrint(where, d);
  const fresh = { message: d.message, digest: d.digest, stack: d.stack, version: process.env.APP_VERSION?.slice(0, 80) || null, lastAt: now };
  const again = async () => {
    const row = await db.appError.findUnique({ where: { fingerprint }, select: { hourStart: true } });
    if (!row) return false;
    const sameHour = now.getTime() - row.hourStart.getTime() < HOUR;
    await db.appError.update({
      where: { fingerprint },
      data: { ...fresh, count: { increment: 1 }, ...(sameHour ? { hourCount: { increment: 1 } } : { hourStart: now, hourCount: 1 }) },
    });
    return true;
  };
  if (await again()) return;
  try {
    await db.appError.create({
      data: { ...fresh, fingerprint, source: where.source, kind: where.kind?.slice(0, 40) ?? null, place: where.place.slice(0, 300), name: d.name, firstAt: now, hourStart: now },
    });
  } catch (e) {
    // Another request met the same error first.
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    await again();
  }
}

/** Keeps an error. Never throws and never waits long: it runs while something is already wrong. */
export async function recordError(where: ErrorPlace, err: unknown, now = new Date()): Promise<void> {
  if (isNoise(err) || !room(now)) return;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("the database did not answer in time")), GIVE_UP_MS);
  });
  try {
    await Promise.race([write(where, err, now), late]);
  } catch (e) {
    console.error("[errors] could not keep an error:", e instanceof Error ? e.message.split("\n").at(-1) : e);
  } finally {
    clearTimeout(timer);
  }
}

/** The last hour: errors never seen before, how often any happened, and the newest one. */
export async function errorFacts(now: Date) {
  const since = new Date(now.getTime() - HOUR);
  const recent = await db.appError.findMany({
    where: { lastAt: { gt: since } },
    orderBy: { lastAt: "desc" },
    take: 200,
    select: { firstAt: true, hourCount: true, message: true, place: true },
  });
  return {
    fresh: recent.filter((e) => e.firstAt > since).length,
    total: recent.reduce((n, e) => n + e.hourCount, 0),
    newest: recent[0] ? `${recent[0].message} (${recent[0].place})` : null,
  };
}

/** Errors not seen since `before` go, with the hourly clean-up. */
export async function purgeAppErrors(before: Date) {
  return (await db.appError.deleteMany({ where: { lastAt: { lt: before } } })).count;
}
