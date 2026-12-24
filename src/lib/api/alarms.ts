// Phase 427: alarms from a monitoring system open requests. One request per alarm: the alarm is
// known by its source and key, a repeat while its request is open is only counted, "resolved" adds
// a note and leaves closing to a technician, and a ceiling on new requests an hour keeps a
// monitoring system that has gone wrong from filling the desk.
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { addComment, createRequest, refFor, RequestError } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";
import type { ApiCaller } from "./caller";
import type { ApiFailure } from "./requests";

export const DEFAULT_ALARM_REQUESTS_PER_HOUR = 30;
/** While a first report is still opening its request, a second one of the same alarm waits this long. */
const OPENING_MS = 60_000;
const HOUR_MS = 3_600_000;

export function alarmRequestsPerHour(env: Record<string, string | undefined> = process.env): number {
  const raw = env.API_ALARM_REQUESTS_PER_HOUR?.trim();
  return raw && /^\d{1,5}$/.test(raw) ? Number(raw) : DEFAULT_ALARM_REQUESTS_PER_HOUR;
}

export const AlarmBody = z.strictObject({
  /** The system that raised it, such as "zabbix" or "nas-01". */
  source: z.string().trim().regex(/^[\w .:@/-]{1,60}$/, { error: "Give the source: up to 60 letters, digits, spaces or . : @ / - _" }),
  /** What it is about, the same on every report of the same problem (a host and check, an alert id). */
  key: z.string().trim().min(1, { error: "Give the alarm's key." }).max(200),
  state: z.enum(["problem", "resolved"]),
  title: z.string().trim().min(1, { error: "Give a title." }).max(200),
  detail: z.string().max(5000).optional(),
  severity: z.enum(["critical", "warning", "info"]).optional(),
});
export type AlarmInput = z.infer<typeof AlarmBody>;

/** The request's subject for an alarm: the source in brackets, so rules and views can pick alarms out. */
export function alarmSubject(input: Pick<AlarmInput, "source" | "title">) {
  return `[${input.source}] ${input.title}`.slice(0, 250);
}

/** The request's description for an alarm. Pure. */
export function alarmDescription(input: AlarmInput, now: Date) {
  const lines = [`Alarm from ${input.source}`, `Key: ${input.key}`, ...(input.severity ? [`Severity: ${input.severity}`] : []), `First reported: ${now.toISOString()}`];
  return input.detail?.trim() ? `${lines.join("\n")}\n\n${input.detail.trim()}` : lines.join("\n");
}

const fail = (status: number, code: string, message: string, fields?: Record<string, string[]>): ApiFailure => ({ status, code, message, fields });

type Outcome = { status: 200 | 201 | 202; data: { opened: boolean; state: "problem" | "resolved"; count: number; request: { number: number; ref: string; url: string } | null; note?: string } };

const REQUEST = { select: { id: true, number: true, kind: true, isDeleted: true, status: { select: { statusType: true } } } } as const;

export async function reportAlarm(caller: ApiCaller, body: Record<string, unknown>, now = new Date()): Promise<Outcome | ApiFailure> {
  const parsed = AlarmBody.safeParse(body);
  if (!parsed.success) return fail(422, "invalid", "Check the fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const input = parsed.data;
  if (!scopeFor(caller.user.grants, "requests", "create")) return fail(403, "forbidden", "The person this key acts as may not create requests.");

  const settings = await getSetting("requests");
  const base = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  const link = (request: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" }) => ({ number: request.number, ref: refFor(request, settings), url: `${base}/requests/${request.number}` });

  const existing = await db.alarm.findUnique({ where: { source_key: { source: input.source, key: input.key } }, include: { request: REQUEST } });
  const live = existing?.request && !existing.request.isDeleted && existing.request.status.statusType !== "COMPLETED" ? existing.request : null;

  if (input.state === "resolved") {
    if (!existing) return { status: 200, data: { opened: false, state: "resolved", count: 0, request: null, note: "No such alarm is known." } };
    const wasProblem = existing.state !== "resolved";
    await db.alarm.update({ where: { id: existing.id }, data: { state: "resolved", resolvedAt: now, lastAt: now } });
    // Closing is a technician's decision: the alarm clearing does not say the cause is dealt with.
    if (live && wasProblem) await addComment(live.id, { kind: "NOTE", body: `The alarm cleared: ${input.title}`, isPublic: false, emailTechnician: false }, caller.actor);
    return { status: 200, data: { opened: false, state: "resolved", count: existing.count, request: live ? link(live) : null } };
  }

  if (existing && live) {
    const back = existing.state === "resolved";
    const row = await db.alarm.update({
      where: { id: existing.id },
      data: { state: "problem", count: { increment: 1 }, lastAt: now, resolvedAt: null, title: input.title, severity: input.severity ?? existing.severity },
    });
    if (back) await addComment(live.id, { kind: "NOTE", body: `The alarm is back: ${input.title}${input.detail?.trim() ? `\n\n${input.detail.trim()}` : ""}`, isPublic: false }, caller.actor);
    return { status: 200, data: { opened: false, state: "problem", count: row.count, request: link(live) } };
  }

  // A new request is needed. Another report of the same alarm may be opening it right now.
  const opening = { status: 202 as const, data: { opened: false, state: "problem" as const, count: existing?.count ?? 1, request: null, note: "Another report of this alarm is opening its request." } };
  if (existing && !existing.requestId && now.getTime() - existing.lastAt.getTime() < OPENING_MS) return opening;

  const ceiling = alarmRequestsPerHour();
  const lately = await db.alarm.count({ where: { apiKeyId: caller.keyId, openedAt: { gt: new Date(now.getTime() - HOUR_MS) } } });
  if (lately >= ceiling) {
    return fail(429, "alarm_limit", `This key's alarms have opened ${lately} requests in the last hour, which is the most allowed (${ceiling}). Nothing was opened for this one.`);
  }

  let alarmId: string;
  let count: number;
  if (existing) {
    // Only one of two reports arriving together gets to open the request.
    const claimed = await db.alarm.updateMany({
      where: { id: existing.id, lastAt: existing.lastAt },
      data: { state: "problem", count: { increment: 1 }, lastAt: now, resolvedAt: null, title: input.title, severity: input.severity ?? null, requestId: null, apiKeyId: caller.keyId },
    });
    if (claimed.count === 0) return opening;
    alarmId = existing.id;
    count = existing.count + 1;
  } else {
    try {
      const row = await db.alarm.create({ data: { source: input.source, key: input.key, state: "problem", severity: input.severity ?? null, title: input.title, firstAt: now, lastAt: now, apiKeyId: caller.keyId } });
      alarmId = row.id;
      count = 1;
    } catch (err) {
      if (typeof err === "object" && err !== null && "code" in err && err.code === "P2002") return opening;
      throw err;
    }
  }

  let created: { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST" };
  try {
    created = await createRequest({ kind: "INCIDENT", subject: alarmSubject(input), description: alarmDescription(input, now), requesterId: caller.user.id }, caller.actor, { source: "console" });
  } catch (err) {
    // Let the next report try again at once.
    await db.alarm.updateMany({ where: { id: alarmId, requestId: null }, data: { lastAt: new Date(0) } });
    if (err instanceof RequestError) return fail(422, "invalid", `The request could not be opened: ${err.message}`);
    throw err;
  }
  await db.alarm.update({ where: { id: alarmId }, data: { requestId: created.id, openedAt: now } });
  await audit({ actorId: caller.user.id, action: "api.alarm", entityType: "Request", entityId: created.id, changes: { apiKey: caller.prefix, source: input.source, key: input.key }, ipAddress: caller.ip });
  return { status: 201, data: { opened: true, state: "problem", count, request: link(created) } };
}
