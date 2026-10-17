import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import { db } from "@/lib/db";
import { MAX_FILE_BYTES, saveBuffer, validateFiles, type StoredFile } from "@/lib/storage";

export function imapConfigured() {
  return Boolean(process.env.IMAP_HOST && process.env.IMAP_USER);
}

const addresses = (a: AddressObject | AddressObject[] | undefined) =>
  (Array.isArray(a) ? a : a ? [a] : []).flatMap((x) => x.value.map((v) => v.address?.toLowerCase() ?? "")).filter(Boolean);

/** Headers kept for loop detection and display. */
const KEPT_HEADERS = ["auto-submitted", "precedence", "x-autoreply", "x-autorespond", "x-auto-response-suppress", "list-id", "return-path"];

/**
 * Fetches unseen messages from the support mailbox into EmailMessage (status RECEIVED),
 * saving attachments to storage, then marks them seen. Duplicates are skipped by Message-ID.
 * Turning them into requests happens in processInboundEmails, so a bug there never loses mail.
 */
export async function pollMailbox(maxMessages = 50) {
  if (!imapConfigured()) return { skipped: "IMAP not configured" };
  const client = new ImapFlow({
    host: process.env.IMAP_HOST!,
    port: Number(process.env.IMAP_PORT || 993),
    secure: (process.env.IMAP_SECURE ?? "true") !== "false",
    auth: { user: process.env.IMAP_USER!, pass: process.env.IMAP_PASSWORD ?? "" },
    logger: false,
  });
  await client.connect();
  let stored = 0;
  const lock = await client.getMailboxLock(process.env.IMAP_MAILBOX || "INBOX");
  try {
    const uids = (await client.search({ seen: false }, { uid: true })) || [];
    for (const uid of uids.slice(0, maxMessages)) {
      const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!msg || !msg.source) continue;
      const parsed = await simpleParser(msg.source);
      const messageId = parsed.messageId ?? `<uid-${uid}-${Date.now()}@inbound>`;
      const exists = await db.emailMessage.findUnique({ where: { messageId } });
      if (!exists) {
        const headers: Record<string, unknown> = {};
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
        stored++;
      }
      await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
    }
  } finally {
    lock.release();
    await client.logout();
  }
  return { stored };
}
