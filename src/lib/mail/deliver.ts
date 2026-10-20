import nodemailer, { type Transporter } from "nodemailer";
import { db } from "@/lib/db";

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
export async function deliverQueuedEmails(batchSize = 25) {
  const due = await db.emailMessage.findMany({
    where: { direction: "OUTBOUND", status: "QUEUED", sendAfter: { lte: new Date() } },
    orderBy: { createdAt: "asc" },
    take: batchSize,
  });
  const transport = getTransport();
  let sent = 0;

  for (const msg of due) {
    // Claim the row so parallel workers never send it twice.
    const claimed = await db.emailMessage.updateMany({
      where: { id: msg.id, status: "QUEUED" },
      data: { status: "SENDING", attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;

    try {
      if (transport) {
        const info = await transport.sendMail({
          from: msg.fromAddress,
          to: msg.toAddresses,
          cc: msg.ccAddresses.length ? msg.ccAddresses : undefined,
          subject: msg.subject,
          text: msg.textBody ?? undefined,
          html: msg.htmlBody ?? undefined,
          messageId: msg.messageId ?? undefined,
          inReplyTo: msg.inReplyTo ?? undefined,
          references: msg.references ?? undefined,
          // Automatic answers say so, and ask auto-responders not to answer them.
          ...((msg.headers as Record<string, unknown> | null)?.["auto-submitted"] ? { headers: { "Auto-Submitted": "auto-replied", "X-Auto-Response-Suppress": "All" } } : {}),
        });
        await db.emailMessage.update({
          where: { id: msg.id },
          data: { status: "SENT", sentAt: new Date(), messageId: msg.messageId ?? info.messageId ?? null, lastError: null },
        });
      } else {
        console.log(`[mail:dev] to=${msg.toAddresses.join(",")} subject="${msg.subject}"`);
        await db.emailMessage.update({ where: { id: msg.id }, data: { status: "SENT", sentAt: new Date() } });
      }
      sent++;
    } catch (err) {
      const attempts = msg.attempts + 1;
      const failed = attempts >= MAX_ATTEMPTS;
      await db.emailMessage.update({
        where: { id: msg.id },
        data: {
          status: failed ? "FAILED" : "QUEUED",
          lastError: String(err instanceof Error ? err.message : err).slice(0, 1000),
          sendAfter: new Date(Date.now() + 2 ** attempts * 60_000),
        },
      });
    }
  }
  return { processed: due.length, sent };
}
