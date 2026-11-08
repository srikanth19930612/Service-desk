import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { MAX_FILE_BYTES, saveBuffer, validateFiles, type StoredFile } from "@/lib/storage";
import { imapOptions, incomingConfig } from "./config";
import { authResultsHeaders, senderAuthOf } from "./sender-auth";
import { fetchUnreadMime, GraphThrottledError } from "./graph";

const addresses = (a: AddressObject | AddressObject[] | undefined) =>
  (Array.isArray(a) ? a : a ? [a] : []).flatMap((x) => x.value.map((v) => v.address?.toLowerCase() ?? "")).filter(Boolean);

/** Headers kept for loop detection and display. */
const KEPT_HEADERS = ["auto-submitted", "precedence", "x-autoreply", "x-autorespond", "x-auto-response-suppress", "list-id", "return-path"];

/**
 * Fetches unseen messages from the support mailbox (IMAP, or Microsoft 365 through Graph) into
 * EmailMessage (status RECEIVED), saving attachments to storage, then marks them seen.
 * Duplicates are skipped by Message-ID.
 * Turning them into requests happens in processInboundEmails, so a bug there never loses mail.
 */
export async function pollMailbox(maxMessages = 50) {
  let config;
  try {
    config = await incomingConfig();
  } catch (err) {
    return { skipped: `Incoming server settings cannot be used: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (!config) return { skipped: "IMAP not configured" };
  if (config.kind === "graph") {
    try {
      return { stored: await fetchUnreadMime(config.graph, config.folder, maxMessages, (mime, id) => storeInbound(mime, `graph-${id}`)) };
    } catch (err) {
      // Asked to slow down: what is left waits for the next run.
      if (err instanceof GraphThrottledError) return { skipped: err.message };
      throw err;
    }
  }
  const client = new ImapFlow(imapOptions(config));
  await client.connect();
  let stored = 0;
  const lock = await client.getMailboxLock(config.mailbox);
  try {
    const uids = (await client.search({ seen: false }, { uid: true })) || [];
    for (const uid of uids.slice(0, maxMessages)) {
      const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!msg || !msg.source) continue;
      if (await storeInbound(msg.source, `uid-${uid}-${Date.now()}`)) stored++;
      await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
    }
  } finally {
    lock.release();
    await client.logout();
  }
  return { stored };
}

/**
 * Keeps one received message (its MIME source) as an EmailMessage, with its attachments saved;
 * false when it is already kept (by Message-ID). Shared by IMAP and Microsoft 365.
 */
export async function storeInbound(source: Buffer, fallbackKey: string): Promise<boolean> {
  const parsed = await simpleParser(source);
  const messageId = parsed.messageId ?? `<${fallbackKey}@inbound>`;
  if (await db.emailMessage.findUnique({ where: { messageId } })) return false;
  const headers: Record<string, unknown> = {};
  // The receiving server's verdict on the sender (Phase 161), and the header it came from.
  const results = authResultsHeaders(parsed.headerLines ?? []);
  const mail = await getSetting("mail");
  headers.senderAuth = senderAuthOf(results, mail.trustedAuthServer);
  if (results.length) headers.authResults = results[0].slice(0, 1000);
  for (const h of KEPT_HEADERS) {
    const v = parsed.headers.get(h);
    if (v !== undefined) headers[h] = typeof v === "string" ? v : JSON.stringify(v);
  }
  headers.fromName = (Array.isArray(parsed.from) ? parsed.from[0] : parsed.from)?.value[0]?.name ?? null;

  // Attachments within our limits are kept; the rest are listed as skipped.
  const files: StoredFile[] = [];
  const skipped: string[] = [];
  for (const a of parsed.attachments ?? []) {
    const name = a.filename ?? "attachment";
    const candidate = new File([new Uint8Array(a.content)], name, { type: a.contentType });
    if (a.size > MAX_FILE_BYTES || validateFiles([candidate])) {
      skipped.push(name);
      continue;
    }
    files.push(await saveBuffer(name, a.contentType, a.content));
  }
  headers.attachments = files;
  if (skipped.length) headers.skippedAttachments = skipped;

  await db.emailMessage.create({
    data: {
      direction: "INBOUND",
      status: "RECEIVED",
      messageId,
      inReplyTo: parsed.inReplyTo ?? null,
      references: Array.isArray(parsed.references) ? parsed.references.join(" ") : (parsed.references ?? null),
      fromAddress: addresses(parsed.from)[0] ?? "unknown@invalid",
      toAddresses: addresses(parsed.to),
      ccAddresses: addresses(parsed.cc),
      subject: (parsed.subject ?? "(no subject)").slice(0, 500),
      textBody: parsed.text ?? null,
      // Kept for reference only; never rendered as HTML.
      htmlBody: typeof parsed.html === "string" ? parsed.html : null,
      headers: headers as object,
    },
  });
  return true;
}
