import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { MailWaitsError, scanConfig, scanMailFiles, type ScanConfig } from "@/lib/scan/service";
import { saveBuffer, validateFiles, type StoredFile } from "@/lib/storage";
import { imapOptions, incomingConfig } from "./config";
import { authResultsHeaders, senderAuthOf } from "./sender-auth";
import { fetchUnreadMime, GraphThrottledError } from "./graph";
import { readBounce } from "./bounce";
import type { RefusedFile } from "./refused-files";

const addresses = (a: AddressObject | AddressObject[] | undefined) =>
  (Array.isArray(a) ? a : a ? [a] : []).flatMap((x) => x.value.map((v) => v.address?.toLowerCase() ?? "")).filter(Boolean);

/** Headers kept for loop detection and display. */
const KEPT_HEADERS = ["auto-submitted", "precedence", "x-autoreply", "x-autorespond", "x-auto-response-suppress", "list-id", "return-path", "content-type"];

/**
 * Fetches unseen messages from the support mailbox (IMAP, or Microsoft 365 through Graph) into
 * EmailMessage (status RECEIVED), saving attachments to storage, then marks them seen.
 * Duplicates are skipped by Message-ID.
 * Turning them into requests happens in processInboundEmails, so a bug there never loses mail.
 * Phase 432: a mail whose files the malware scanner cannot look at just now stays unread and is
 * counted as waiting; the mails after it are read all the same.
 */
export async function pollMailbox(maxMessages = 50, scan?: ScanConfig) {
  let config;
  try {
    config = await incomingConfig();
  } catch (err) {
    return { skipped: `Incoming server settings cannot be used: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (!config) return { skipped: "IMAP not configured" };
  // Once the scanner is known to be away, later mails with files wait without asking it again.
  const scanner = { away: false };
  let waiting = 0;
  const take = async (source: Buffer, key: string): Promise<boolean | "later"> => {
    try {
      return await storeInbound(source, key, scan, scanner);
    } catch (err) {
      if (!(err instanceof MailWaitsError)) throw err;
      scanner.away = true;
      waiting++;
      return "later";
    }
  };
  const result = (stored: number) => (waiting ? { stored, waiting } : { stored });
  if (config.kind === "graph") {
    try {
      return result(await fetchUnreadMime(config.graph, config.folder, maxMessages, (mime, id) => take(mime, `graph-${id}`)));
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
      const took = await take(msg.source, `uid-${uid}-${Date.now()}`);
      if (took === "later") continue;
      if (took) stored++;
      await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
    }
  } finally {
    lock.release();
    await client.logout();
  }
  return result(stored);
}

/**
 * Keeps one received message (its MIME source) as an EmailMessage, with its attachments saved;
 * false when it is already kept (by Message-ID). Shared by IMAP and Microsoft 365. Throws
 * MailWaitsError, with nothing kept, when its files have to wait for the malware scanner.
 */
export async function storeInbound(source: Buffer, fallbackKey: string, scan?: ScanConfig, scanner: { away: boolean } = { away: false }): Promise<boolean> {
  // Pictures inside the text stay files of the mail: the parser would otherwise copy their bytes
  // into the HTML that is kept, past the size limit, the file types and the malware scan.
  const parsed = await simpleParser(source, { skipImageLinks: true });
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

  // Phase 449: a report that a mail of ours did not arrive: who did not get it, and which mail.
  const bounce = readBounce(String(headers["content-type"] ?? ""), parsed.text ?? "", source.toString("latin1"), `${parsed.inReplyTo ?? ""} ${[parsed.references ?? []].flat().join(" ")}`);
  if (bounce) headers.bounce = bounce;

  // Attachments within our limits are kept; the rest are listed as skipped. Phase 432: so is a
  // file the malware scanner names, or one it cannot look at while it is there. All are looked at
  // before any is stored: when the scanner is away and files are to be refused then, the mail is
  // not kept at all and stays unread in the mailbox, so nothing of it is lost and a later reading
  // takes it whole.
  const files: StoredFile[] = [];
  const skipped: string[] = [];
  // Phase 504: why each was left out, for the technician and the sender.
  const refused: RefusedFile[] = [];
  const candidates: { name: string; type: string; content: Buffer }[] = [];
  const sender = addresses(parsed.from)[0] ?? "an unknown sender";
  const rules = await getSetting("fileRules");
  for (const a of parsed.attachments ?? []) {
    const name = a.filename ?? "attachment";
    const candidate = new File([new Uint8Array(a.content)], name, { type: a.contentType });
    if (validateFiles([candidate], rules)) {
      const most = Math.min(rules.maxFileMb, rules.maxTotalMb);
      skipped.push(name);
      refused.push({ name, why: a.size > most * 1024 * 1024 ? `larger than ${most} MB` : "this type of file is not allowed" });
    } else candidates.push({ name, type: a.contentType, content: a.content });
  }
  const waits = () => new MailWaitsError("The malware scanner does not answer: a mail with files waits in the mailbox until it does.");
  if (candidates.some((a) => a.content.length > 0)) {
    const config = scan ?? (await scanConfig());
    if (scanner.away && config.enabled && config.whenDown === "refuse") throw waits();
    const verdicts = await scanMailFiles(
      candidates.map((a) => ({ name: a.name, data: a.content })),
      config,
      `a mail from ${sender}`,
    );
    if (verdicts.state === "wait") throw waits();
    for (const [i, a] of candidates.entries()) {
      if (verdicts.leftOut.has(i)) {
        skipped.push(a.name);
        refused.push({ name: a.name, why: "stopped by the virus check" });
      }
      // Scanned just above.
      else files.push(await saveBuffer(a.name, a.type, a.content, { scan: false }));
    }
  } else {
    for (const a of candidates) files.push(await saveBuffer(a.name, a.type, a.content, { scan: false }));
  }
  headers.attachments = files;
  if (skipped.length) headers.skippedAttachments = skipped;
  if (refused.length) headers.refusedFiles = refused;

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
