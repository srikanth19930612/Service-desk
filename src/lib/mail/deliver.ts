import { existsSync } from "node:fs";
import nodemailer, { type Transporter } from "nodemailer";
import { db } from "@/lib/db";
import { storagePath, storedFiles } from "@/lib/storage";
import { logSystem } from "@/lib/system-log";
import { withInstanceName } from "@/lib/instance";
import { getSetting } from "@/lib/settings";
import { senderHeaders } from "./outbox";

const MAX_ATTEMPTS = 5;
let transporter: Transporter | null | undefined;

/** The SMTP transport, or null when SMTP_HOST is not set. */
export function getTransport(): Transporter | null {
  if (transporter !== undefined) return transporter;
  const host = process.env.SMTP_HOST;
  if (!host) {
    transporter = null;
    return null;
  }
  const port = Number(process.env.SMTP_PORT || 587);
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
  });
  return transporter;
}

/**
 * Sends queued outbound emails. Without SMTP configured, messages are logged and marked
 * sent so development works offline. Failed sends back off exponentially.
 */
export async function deliverQueuedEmails(batchSize = 25, transport: Pick<Transporter, "sendMail"> | null = getTransport()) {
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

    try {
      // Files are streamed from storage; one gone since the mail was queued is left out and noted.
      const files = storedFiles(msg.attachments);
      const present = files.filter((f) => existsSync(storagePath(f.storageKey)));
      const missing = files.filter((f) => !present.includes(f)).map((f) => f.fileName);
      const note = missing.length ? `Sent without missing files: ${missing.join(", ")}` : null;
      if (transport) {
        const info = await transport.sendMail({
          ...(mail ? senderHeaders(msg.fromAddress, mail) : { from: msg.fromAddress }),
          to: msg.toAddresses,
          cc: msg.ccAddresses.length ? msg.ccAddresses : undefined,
          bcc: msg.bccAddresses.length ? msg.bccAddresses : undefined,
          attachments: present.length ? present.map((f) => ({ filename: f.fileName, path: storagePath(f.storageKey), contentType: f.mimeType })) : undefined,
          subject: msg.subject,
          text: msg.textBody ?? undefined,
          html: msg.htmlBody ? withInstanceName(msg.htmlBody, name) : undefined,
          messageId: msg.messageId ?? undefined,
          inReplyTo: msg.inReplyTo ?? undefined,
          references: msg.references ?? undefined,
          // Automatic answers say so, and ask auto-responders not to answer them.
          ...((msg.headers as Record<string, unknown> | null)?.["auto-submitted"] ? { headers: { "Auto-Submitted": "auto-replied", "X-Auto-Response-Suppress": "All" } } : {}),
        });
        await db.emailMessage.update({
          where: { id: msg.id },
          data: { status: "SENT", sentAt: new Date(), messageId: msg.messageId ?? info.messageId ?? null, lastError: note },
        });
      } else {
        console.log(`[mail:dev] to=${msg.toAddresses.join(",")} subject="${msg.subject}"${present.length ? ` files=${present.length}` : ""}`);
        await db.emailMessage.update({ where: { id: msg.id }, data: { status: "SENT", sentAt: new Date(), lastError: note } });
      }
      sent++;
    } catch (err) {
      const attempts = msg.attempts + 1;
      const failed = attempts >= MAX_ATTEMPTS;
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
      }
    }
  }
  return { processed: due.length, sent };
}
