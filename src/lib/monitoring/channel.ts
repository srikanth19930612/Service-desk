// Phase 396: alerts to a place outside the desk, such as a Teams channel, besides the bell and mail.
// An announcement is queued with the problem's own transaction (AlertPost), so it is made once, and
// the worker posts it, trying again for a day: a channel that is down for a while still hears.
import { audit } from "@/lib/audit";
import { guardedCall } from "@/lib/automation/webhooks";
import { webhookUrlError } from "@/lib/automation/webhook-url";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { canSealSecrets, openSecret, sealSecret } from "@/lib/secret-box";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import { STATUS_PATH } from "./checks";

type Tx = Prisma.TransactionClient | typeof db;
export type ChannelFormat = SettingValue<"alertChannel">["format"];
export type AlertKind = "problem" | "resolved" | "test";
export type AlertMessage = { kind: AlertKind; title: string; body: string };

/** Minutes until the next try after each failed one; after the last the post is given up on. */
export const RETRY_MINUTES = [1, 2, 5, 15, 30, 60, 180, 360, 720];

/** Card text is Markdown: a message taken from an error must not turn into a link or formatting. */
const plain = (text: string) =>
  text
    .replace(/[[\]]/g, (c) => (c === "[" ? "(" : ")"))
    .replace(/[*_`~]/g, "")
    .slice(0, 1500);

/** What is posted. "teams": an Adaptive Card in the envelope the Teams Workflows app takes; "json": plain fields. Pure. */
export function channelPayload(format: ChannelFormat, m: AlertMessage, base: string): object {
  const url = `${base.replace(/\/$/, "")}${STATUS_PATH}`;
  if (format === "json") return { kind: m.kind, title: m.title, text: m.body, url };
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", text: plain(m.title), weight: "Bolder", size: "Medium", wrap: true, color: m.kind === "problem" ? "Attention" : m.kind === "resolved" ? "Good" : "Default" },
            { type: "TextBlock", text: plain(m.body), wrap: true },
          ],
          actions: [{ type: "Action.OpenUrl", title: "Open System status", url }],
        },
      },
    ],
  };
}

/** Why an address cannot be used, or null. Https only: the address itself is the key to the channel. */
export function channelUrlError(url: string): string | null {
  const bad = webhookUrlError(url);
  if (bad) return bad;
  return new URL(url).protocol === "https:" ? null : "Use an https:// address: whoever knows it can post to the channel.";
}

/** What the page shows: never the address, only the host it points at. */
export async function channelView() {
  const s = await getSetting("alertChannel");
  let host: string | null = null;
  let unreadable = false;
  if (s.url) {
    try {
      host = new URL(openSecret(s.url)).hostname;
    } catch {
      unreadable = true;
    }
  }
  return { enabled: s.enabled, format: s.format, host, unreadable, canSeal: canSealSecrets() };
}

export type ChannelResult = { ok: true } | { ok: false; fieldErrors: Record<string, string[]> };

/** Saves the channel. An empty address keeps the saved one. */
export async function saveChannel(input: { enabled: boolean; format: string; url: string }, actorId: string): Promise<ChannelResult> {
  const before = await getSetting("alertChannel");
  const format: ChannelFormat = input.format === "json" ? "json" : "teams";
  const typed = input.url.trim();
  const refuse = (why: string): ChannelResult => ({ ok: false, fieldErrors: { channelUrl: [why] } });
  let url = before.url;
  if (typed) {
    const bad = typed.length > 2000 ? "Use a shorter address (2000 characters at most)." : channelUrlError(typed);
    if (bad) return refuse(bad);
    if (!canSealSecrets()) return refuse("The server cannot keep secrets yet: set SETTINGS_SECRET_KEY in the server configuration.");
    url = sealSecret(typed);
  }
  if (input.enabled && !url) return refuse("Paste the channel's address to switch this on.");
  await saveSetting("alertChannel", { enabled: input.enabled, format, url });
  await audit({ actorId, action: "update", entityType: "Setting.alertChannel", changes: { enabled: input.enabled, format, address: typed ? "changed" : url ? "kept" : "none" } });
  return { ok: true };
}

/** One post now. Returns the reason it failed, or null. */
async function post(m: AlertMessage): Promise<string | null> {
  const s = await getSetting("alertChannel");
  try {
    if (!s.url) return "No address is saved.";
    const url = openSecret(s.url);
    // Checked again where it is used, not only where it was typed.
    const bad = channelUrlError(url);
    if (bad) return bad;
    const status = await guardedCall(url, "POST", { "Content-Type": "application/json" }, JSON.stringify(channelPayload(s.format, m, appUrl())));
    return status >= 200 && status < 300 ? null : `The channel answered HTTP ${status}.`;
  } catch (err) {
    // Never the address: it is a key, and this text is shown and logged.
    return (err instanceof Error ? err.message : String(err)).replace(/https?:\/\/\S+/g, "(address)").slice(0, 300);
  }
}

/** "Send a test": posted right away, whether or not the channel is switched on. */
export async function testChannel(actorId: string): Promise<string | null> {
  const problem = await post({ kind: "test", title: "Test from the service desk", body: "Alerts about the service desk will arrive here." });
  await audit({ actorId, action: "test", entityType: "Setting.alertChannel", changes: { sent: !problem } });
  return problem;
}

/** Queues an announcement when the channel is on. */
export async function queueAlertPost(tx: Tx, m: AlertMessage, now = new Date()) {
  const s = await getSetting("alertChannel", tx);
  if (!s.enabled || !s.url) return false;
  await tx.alertPost.create({ data: { kind: m.kind, title: m.title.slice(0, 200), body: m.body.slice(0, 1500), createdAt: now, nextTryAt: now } });
  return true;
}

/** Worker, every minute: makes the posts that are due, oldest first. */
export async function deliverAlertPosts(now = new Date(), send: (m: AlertMessage) => Promise<string | null> = post) {
  const out = { sent: 0, failed: 0, gaveUp: 0 };
  if (!(await getSetting("alertChannel")).enabled) return out;
  const due = await db.alertPost.findMany({ where: { sentAt: null, gaveUpAt: null, nextTryAt: { lte: now } }, orderBy: { id: "asc" }, take: 20 });
  for (const p of due) {
    const wait = RETRY_MINUTES[p.attempts];
    // Claimed by moving its next try, so two workers do not both post it; a worker that dies here leaves it to be tried again.
    const claim = await db.alertPost.updateMany({
      where: { id: p.id, attempts: p.attempts, sentAt: null, gaveUpAt: null },
      data: { attempts: { increment: 1 }, nextTryAt: new Date(now.getTime() + (wait ?? 60) * 60_000) },
    });
    if (claim.count !== 1) continue;
    const problem = await send({ kind: p.kind as AlertKind, title: p.title, body: p.body });
    if (!problem) {
      await db.alertPost.update({ where: { id: p.id }, data: { sentAt: new Date(), lastError: null } });
      out.sent++;
    } else {
      await db.alertPost.update({ where: { id: p.id }, data: { lastError: problem, gaveUpAt: wait === undefined ? now : null } });
      out[wait === undefined ? "gaveUp" : "failed"]++;
    }
  }
  return out;
}

/** The channel's own state: posts tried three times and not through, and the newest reason. */
export async function channelFacts(now: Date) {
  const s = await getSetting("alertChannel");
  if (!s.enabled) return { on: false, stuck: 0, lastError: null };
  const stuck = { sentAt: null, attempts: { gte: 3 }, createdAt: { gte: new Date(now.getTime() - 48 * 3_600_000) } };
  const [count, newest] = await Promise.all([db.alertPost.count({ where: stuck }), db.alertPost.findFirst({ where: stuck, orderBy: { id: "desc" }, select: { lastError: true } })]);
  return { on: true, stuck: count, lastError: newest?.lastError ?? null };
}
