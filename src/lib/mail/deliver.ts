import nodemailer, { type Transporter } from "nodemailer";
import { db } from "@/lib/db";
import { storedFilePath, storedFiles } from "@/lib/storage";
import { logSystem } from "@/lib/system-log";
import { withInstanceName } from "@/lib/instance";
import { getSetting } from "@/lib/settings";
import { createHash } from "node:crypto";
import { outgoingConfig, smtpOptions, type OutgoingConfig } from "./config";
import { graphTransport } from "./graph";
import { senderHeaders } from "./outbox";
import { sendRefusals, type MailBounce } from "./bounce";
import { noteUndelivered } from "./undelivered";
import { isCustomerMail } from "@/lib/requests/customer-mail";

const MAX_ATTEMPTS = 5;

export const NO_SERVER = "No outgoing mail server is set up: mail waits in the queue until one is set in Setup > Mail server settings or SMTP_HOST.";

/** Whether mail with no server must wait rather than be logged as sent: in production. */
export const logOnlyRefused = (env: Record<string, string | undefined> = process.env) => env.NODE_ENV === "production";
let cached: { key: string; transport: Transporter } | null = null;

/** A transport for these settings (SMTP, or Microsoft 365 through Graph), kept while they stay the same, so a save in Setup takes effect at once. */
export function transportFor(c: OutgoingConfig): Transporter {
  // Where the settings come from counts too: it decides whether the address is checked (SEC-36).
  const key = createHash("sha256")
    .update(c.kind === "graph" ? JSON.stringify(["graph", c.graph]) : JSON.stringify(["smtp", c.source, smtpOptions(c)]))
    .digest("hex");
  if (cached?.key !== key) {
    cached?.transport.close();
    cached = { key, transport: c.kind === "graph" ? graphTransport(c.graph) : nodemailer.createTransport(smtpOptions(c)) };
  }
  return cached.transport;
}

/** The SMTP transport in use, or null when no outgoing server is set. Throws when a saved password cannot be opened. */
export async function getTransport(): Promise<Transporter | null> {
  const c = await outgoingConfig();
  return c ? transportFor(c) : null;
}

/**
 * Sends queued outbound emails. Without an outgoing server, development logs them and marks them
 * sent, so it works offline; production leaves them queued. Failed sends back off exponentially. A transport passed
 * in is used as it is (null: log only); otherwise the server in use is looked up first, and
 * when its settings cannot be read nothing is claimed, so no mail loses a try.
 */
export async function deliverQueuedEmails(batchSize = 25, given?: Pick<Transporter, "sendMail"> | null): Promise<{ processed: number; sent: number; skipped?: string }> {
  let transport = given ?? null;
  // Servers saved in Setup send from their own address.
  let from: string | null = null;
  if (given === undefined) {
    let c: OutgoingConfig | null;
    try {
      c = await outgoingConfig();
    } catch (err) {
      return { processed: 0, sent: 0, skipped: `Outgoing server settings cannot be used: ${err instanceof Error ? err.message : String(err)}` };
    }
    // Phase 165: in production, mail is never marked sent when it only went to the log. It waits
    // in the queue, and goes out once an outgoing server is set (Setup shows the warning).
    if (!c && logOnlyRefused()) return { processed: 0, sent: 0, skipped: NO_SERVER };
    transport = c ? transportFor(c) : null;
    if (c?.source === "setup") from = c.from;
  }
  const due = await db.emailMessage.findMany({
    where: { direction: "OUTBOUND", status: "QUEUED", sendAfter: { lte: new Date() } },
    orderBy: { createdAt: "asc" },
    take: batchSize,
  });
  let sent = 0;
  const name = due.length ? (await getSetting("instance")).name : "";
  // Setup > Mail server settings: the name replies go out with, and where they are answered.
  const mail = due.length ? await getSetting("mail") : null;

  for (const msg of due) {
    // Claim the row so parallel workers never send it twice.
    const claimed = await db.emailMessage.updateMany({
      where: { id: msg.id, status: "QUEUED" },
      data: { status: "SENDING", attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;
    let refused: Omit<MailBounce, "at">[] = [];

    try {
      // Files are streamed from storage; one gone since the mail was queued is left out and noted.
      const files = storedFiles(msg.attachments);
      const places = await Promise.all(files.map((f) => storedFilePath(f.storageKey).catch(() => null)));
      const present = files.flatMap((f, i) => (places[i] ? [{ filename: f.fileName, path: places[i], contentType: f.mimeType, ...(f.cid ? { cid: f.cid } : {}) }] : []));
      const missing = files.filter((_, i) => !places[i]).map((f) => f.fileName);
      const note = missing.length ? `Sent without missing files: ${missing.join(", ")}` : null;
      if (transport) {
        const info = await transport.sendMail({
          ...(mail ? senderHeaders(from ?? msg.fromAddress, mail) : { from: from ?? msg.fromAddress }),
          to: msg.toAddresses,
          cc: msg.ccAddresses.length ? msg.ccAddresses : undefined,
          bcc: msg.bccAddresses.length ? msg.bccAddresses : undefined,
          attachments: present.length ? present : undefined,
          subject: msg.sentSubject ?? msg.subject,
          // Phase 448: with the request's one subject, a staff mail's text says first what it is about (a customer's has its heading).
          text: msg.textBody && msg.sentSubject && !(msg.notificationEvent && isCustomerMail(msg.notificationEvent)) ? `${msg.subject}\n\n${msg.textBody}` : (msg.textBody ?? undefined),
          html: msg.htmlBody ? withInstanceName(msg.htmlBody, name) : undefined,
          messageId: msg.messageId ?? undefined,
          inReplyTo: msg.inReplyTo ?? undefined,
          references: msg.references ?? undefined,
          // Automatic answers and notices say so, and ask auto-responders not to answer them.
          ...((msg.headers as Record<string, unknown> | null)?.["auto-submitted"] ? { headers: { "Auto-Submitted": (msg.headers as Record<string, unknown>)["auto-submitted"] === "auto-generated" ? "auto-generated" : "auto-replied", "X-Auto-Response-Suppress": "All" } } : {}),
        });
        await db.emailMessage.update({
          where: { id: msg.id },
          data: { status: "SENT", sentAt: new Date(), messageId: msg.messageId ?? info.messageId ?? null, lastError: note },
        });
        // Phase 449: taken for some people, refused for others.
        refused = sendRefusals(info);
      } else {
        console.log(`[mail:dev] to=${msg.toAddresses.join(",")} subject="${msg.subject}"${present.length ? ` files=${present.length}` : ""}`);
        await db.emailMessage.update({ where: { id: msg.id }, data: { status: "SENT", sentAt: new Date(), lastError: note } });
      }
      sent++;
    } catch (err) {
      const attempts = msg.attempts + 1;
      // A mail Microsoft 365 refuses as too large fails at once: another try would not mend it.
      // Phase 449: nor would it when the server knows none of the addresses.
      refused = sendRefusals(err);
      const nobody = refused.length > 0 && refused.every((r) => r.kind === "ADDRESS") && refused.length >= new Set([...msg.toAddresses, ...msg.ccAddresses, ...msg.bccAddresses].map((a) => a.toLowerCase())).size;
      const failed = attempts >= MAX_ATTEMPTS || nobody || (err as { permanent?: boolean } | null)?.permanent === true;
      const error = String(err instanceof Error ? err.message : err).slice(0, 1000);
      await db.emailMessage.update({
        where: { id: msg.id },
        data: {
          status: failed ? "FAILED" : "QUEUED",
          lastError: error,
          sendAfter: new Date(Date.now() + 2 ** attempts * 60_000),
        },
      });
      // Given up after every retry: the System log says so.
      if (failed) {
        await logSystem({
          message: `Mail "${msg.subject.slice(0, 120)}" to ${msg.toAddresses.join(", ").slice(0, 200)} could not be sent after ${attempts} attempts.`,
          module: "Mail",
          subModule: "Outgoing",
          action: "Send",
          type: "ERROR",
          probableCause: error,
        });
        // Its request says so too, with the server's own words.
        if (!refused.length) {
          const kind = /too large/i.test(error) ? "SIZE" : "OTHER";
          refused = msg.toAddresses.map((a) => ({ address: a.toLowerCase(), kind, code: null, detail: error.slice(0, 500) }));
        }
      } else refused = [];
    }
    if (refused.length) await noteUndelivered(msg.id, refused).catch((err) => console.error(`[mail] could not note the refusals of ${msg.id}`, err));
  }
  return { processed: due.length, sent };
}
