// Webhook custom actions: calls are queued as WebhookCall rows and made by the worker, so a
// slow endpoint never holds up the person saving a request.
import { db } from "@/lib/db";
import { NOTIFY_INCLUDE, placeholderValues } from "@/lib/requests/notify";
import { getSetting } from "@/lib/settings";
import { fillPlaceholders, parseAction, webhookUrlError, type WebhookConfig } from "./actions";
import type * as z from "zod";

type Config = z.infer<typeof WebhookConfig>;

/** Calls per UTC day across all webhooks; later calls wait for the next day. */
export const WEBHOOK_DAILY_LIMIT = 3000;
const TIMEOUT_MS = 10_000;

/** The URL, headers and body one call would send, with placeholders filled in. Pure. */
export function renderWebhook(config: Config, values: Record<string, string | null | undefined>) {
  const url = new URL(fillPlaceholders(config.url, values));
  const pairs = config.params.map((p) => [p.name, fillPlaceholders(p.value, values)] as const);
  const headers: Record<string, string> = {};
  for (const h of config.headers) headers[h.name] = fillPlaceholders(h.value, values);
  let body: string | null = null;
  if (config.method === "GET" || config.method === "DELETE") {
    for (const [k, v] of pairs) url.searchParams.set(k, v);
  } else {
    body = JSON.stringify(Object.fromEntries(pairs));
    headers["Content-Type"] ??= "application/json";
  }
  return { url: url.toString(), method: config.method, headers, body };
}

export const SAMPLE_VALUES: Record<string, string> = {
  "request.ref": "INC-0",
  "request.subject": "Test call from the service desk",
  "request.description": "This is a test.",
  "request.status": "Open",
  "request.priority": "Medium",
  "request.dueBy": "Not set",
  "request.link": "https://example.invalid/requests/0",
  "request.portalLink": "https://example.invalid/portal/requests/0",
  "request.resolution": "",
  "requester.name": "Test requester",
  "technician.name": "Unassigned",
  "group.name": "No group",
};

async function valuesFor(requestId: string) {
  const request = await db.request.findUnique({ where: { id: requestId }, include: NOTIFY_INCLUDE });
  if (!request) return null;
  return placeholderValues(request, await getSetting("requests"));
}

/** Queues one call for the worker. */
export async function queueWebhook(action: { id: string }, config: Config, requestId: string) {
  const values = await valuesFor(requestId);
  if (!values) return null;
  const rendered = renderWebhook(config, values);
  return db.webhookCall.create({ data: { actionId: action.id, requestId, ...rendered, headers: rendered.headers } });
}

async function send(call: { url: string; method: string; headers: unknown; body: string | null }) {
  const started = Date.now();
  const bad = webhookUrlError(call.url);
  if (bad) return { statusCode: null, error: bad, durationMs: 0 };
  try {
    const res = await fetch(call.url, {
      method: call.method,
      headers: (call.headers ?? {}) as Record<string, string>,
      body: call.body ?? undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "manual",
    });
    return { statusCode: res.status, error: res.ok ? null : `HTTP ${res.status}`, durationMs: Date.now() - started };
  } catch (err) {
    return { statusCode: null, error: (err as Error).name === "TimeoutError" ? "Timed out after 10 seconds" : String((err as Error).message ?? err).slice(0, 500), durationMs: Date.now() - started };
  }
}

/** Number of calls already made today (UTC). */
export async function callsToday(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return db.webhookCall.count({ where: { attemptedAt: { gte: start } } });
}

/** Worker: makes the waiting calls, oldest first, up to the daily limit. */
export async function deliverWebhooks(now = new Date(), batch = 25) {
  const used = await callsToday(now);
  const room = Math.max(0, WEBHOOK_DAILY_LIMIT - used);
  if (room === 0) return { sent: 0, limited: true };
  const pending = await db.webhookCall.findMany({ where: { attemptedAt: null }, orderBy: { createdAt: "asc" }, take: Math.min(batch, room) });
  let sent = 0;
  for (const call of pending) {
    // Claim it so two workers do not both call.
    const claim = await db.webhookCall.updateMany({ where: { id: call.id, attemptedAt: null }, data: { attemptedAt: now } });
    if (claim.count !== 1) continue;
    const result = await send(call);
    await db.webhookCall.update({ where: { id: call.id }, data: result });
    sent++;
  }
  return { sent, limited: false };
}

/** "Save and test": one call with sample values, made right away. Returns the logged call. */
export async function testWebhook(actionId: string) {
  const action = await db.customAction.findUniqueOrThrow({ where: { id: actionId } });
  const parsed = parseAction(action);
  if (parsed?.kind !== "WEBHOOK") throw new Error("Not a webhook.");
  const rendered = renderWebhook(parsed.config, SAMPLE_VALUES);
  const result = await send(rendered);
  return db.webhookCall.create({ data: { actionId, ...rendered, headers: rendered.headers, attemptedAt: new Date(), ...result } });
}
