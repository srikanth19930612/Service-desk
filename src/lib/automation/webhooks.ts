// Webhook custom actions: calls are queued as WebhookCall rows and made by the worker, so a
// slow endpoint never holds up the person saving a request.
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { db } from "@/lib/db";
import { BlockedAddressError, guardedLookup } from "@/lib/net/address-guard";
import { canSealSecrets, openSecret, sealSecret } from "@/lib/secret-box";
import { NOTIFY_INCLUDE, placeholderValues } from "@/lib/requests/notify";
import { getSetting } from "@/lib/settings";
import { fillPlaceholders, parseAction, type WebhookConfig } from "./actions";
import { globalKeysIn } from "./global-variables";
import { loadGlobalValues } from "./global-variables-data";
import { webhookUrlError } from "./webhook-url";
import type * as z from "zod";

type Config = z.infer<typeof WebhookConfig>;

/** Calls per UTC day across all webhooks; later calls wait for the next day. */
export const WEBHOOK_DAILY_LIMIT = 3000;
const TIMEOUT_MS = 10_000;

// Header values often carry API keys. They are sealed in the database (the action's settings and
// each logged call) whenever SETTINGS_SECRET_KEY is set, and opened only to make the call or to
// show them to an admin on the action's page (SEC-14). Values saved before stay readable.
const SEALED = "v1:";

export function sealHeaderValue(value: string) {
  return value && canSealSecrets() && !value.startsWith(SEALED) ? sealSecret(value) : value;
}

export function openHeaderValue(value: string) {
  return value.startsWith(SEALED) ? openSecret(value) : value;
}

/** Sealed copies of a webhook config's header values (for saving). */
export function sealConfigHeaders<T extends { headers: { name: string; value: string }[] }>(config: T): T {
  return { ...config, headers: config.headers.map((h) => ({ ...h, value: sealHeaderValue(h.value) })) };
}

/** The header values as typed, for the action's page; one that cannot be opened shows empty. */
export function openConfigHeaders<T extends { headers?: unknown }>(config: T): T {
  if (!Array.isArray(config.headers)) return config;
  return {
    ...config,
    headers: (config.headers as { name: string; value: string }[]).map((h) => {
      try {
        return { ...h, value: openHeaderValue(String(h.value ?? "")) };
      } catch {
        return { ...h, value: "" };
      }
    }),
  };
}

function sealHeaders(headers: Record<string, string>) {
  return Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, sealHeaderValue(v)]));
}

function openHeaders(headers: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries((headers ?? {}) as Record<string, string>)) {
    try {
      out[k] = openHeaderValue(String(v));
    } catch {
      throw new Error(`The saved value of the ${k} header cannot be read (SETTINGS_SECRET_KEY changed or missing). Enter it again.`);
    }
  }
  return out;
}

/** A logged call that never went out, with the reason. */
function refusedCall(actionId: string, requestId: string | null, config: Config, err: unknown) {
  return db.webhookCall.create({
    data: { actionId, requestId, url: config.url, method: config.method, headers: {}, body: null, attemptedAt: new Date(), statusCode: null, error: String((err as Error).message ?? err).slice(0, 500), durationMs: 0 },
  });
}

/** The URL, headers and body one call would send, with placeholders filled in. Pure. */
export function renderWebhook(config: Config, values: Record<string, string | null | undefined>) {
  const url = new URL(fillPlaceholders(config.url, values));
  const pairs = config.params.map((p) => [p.name, fillPlaceholders(p.value, values)] as const);
  const headers: Record<string, string> = {};
  for (const h of config.headers) headers[h.name] = fillPlaceholders(openHeaderValue(h.value), values);
  let body: string | null = null;
  if (config.method === "GET" || config.method === "DELETE") {
    for (const [k, v] of pairs) url.searchParams.set(k, v);
  } else {
    body = JSON.stringify(Object.fromEntries(pairs));
    headers["Content-Type"] ??= "application/json";
  }
  return { url: url.toString(), method: config.method, headers, body };
}

/**
 * Phase 246: the global variables a webhook uses must exist and be readable; a call is refused
 * (and logged with the reason) rather than sent with an empty key.
 */
export function checkGlobals(config: Config, globals: { values: Record<string, string>; unreadable: string[] }) {
  const texts = [config.url, ...config.params.map((p) => p.value), ...config.headers.map((h) => openHeaderValue(h.value))];
  for (const key of new Set(texts.flatMap(globalKeysIn))) {
    if (globals.unreadable.includes(key)) throw new Error(`The global variable ${key} cannot be read (SETTINGS_SECRET_KEY changed or missing). Enter it again in Global variables.`);
    if (!(key in globals.values)) throw new Error(`There is no global variable ${key}.`);
  }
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
  const globals = await loadGlobalValues();
  let rendered: ReturnType<typeof renderWebhook>;
  try {
    checkGlobals(config, globals);
    rendered = renderWebhook(config, { ...values, ...globals.values });
  } catch (err) {
    // A header that can no longer be opened must not stop the request from saving.
    return refusedCall(action.id, requestId, config, err);
  }
  return db.webhookCall.create({ data: { actionId: action.id, requestId, ...rendered, headers: sealHeaders(rendered.headers) } });
}

/**
 * One HTTP call through the address guard: the host's addresses are checked as the connection is
 * made, so a name pointing inside is refused. Redirects are not followed; the answer's body is
 * not kept.
 */
export function guardedCall(url: string, method: string, headers: Record<string, string>, body: string | null): Promise<number> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    // The whole call is capped, not only idle time, so an endpoint that answers slowly or never
    // finishes its body cannot hold up the calls queued behind it.
    const timer = setTimeout(() => req.destroy(Object.assign(new Error("Timed out after 10 seconds"), { name: "TimeoutError" })), TIMEOUT_MS);
    const done = <T,>(f: (v: T) => void) => (v: T) => {
      clearTimeout(timer);
      f(v);
    };
    const req = (u.protocol === "https:" ? httpsRequest : httpRequest)(u, { method, headers, lookup: guardedLookup() as never }, (res) => {
      // The status is all that is kept: answer at once and drop the body.
      done(resolve)(res.statusCode ?? 0);
      res.destroy();
    });
    req.on("error", done(reject));
    if (body != null) req.write(body);
    req.end();
  });
}

async function send(c: { url: string; method: string; headers: unknown; body: string | null }) {
  const started = Date.now();
  const bad = webhookUrlError(c.url);
  if (bad) return { statusCode: null, error: bad, durationMs: 0 };
  try {
    const status = await guardedCall(c.url, c.method, openHeaders(c.headers), c.body);
    return { statusCode: status, error: status >= 200 && status < 300 ? null : `HTTP ${status}`, durationMs: Date.now() - started };
  } catch (err) {
    const e = err as Error;
    const error = e instanceof BlockedAddressError ? e.message : e.name === "TimeoutError" ? "Timed out after 10 seconds" : String(e.message ?? e).slice(0, 500);
    return { statusCode: null, error, durationMs: Date.now() - started };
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
  const globals = await loadGlobalValues();
  let rendered: ReturnType<typeof renderWebhook>;
  try {
    checkGlobals(parsed.config, globals);
    rendered = renderWebhook(parsed.config, { ...SAMPLE_VALUES, ...globals.values });
  } catch (err) {
    return refusedCall(actionId, null, parsed.config, err);
  }
  const result = await send(rendered);
  return db.webhookCall.create({ data: { actionId, ...rendered, headers: sealHeaders(rendered.headers), attemptedAt: new Date(), ...result } });
}
