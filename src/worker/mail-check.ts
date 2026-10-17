// Checks the mail settings without touching any request:
//   npm run mail:check                       log in to SMTP and IMAP, report, send nothing
//   npm run mail:check -- --send you@x.com   also send one test email to that address
import "dotenv/config";
import { ImapFlow } from "imapflow";
import { getTransport } from "@/lib/mail/deliver";
import { defaultFrom } from "@/lib/mail/outbox";

async function checkSmtp(sendTo: string | null) {
  const transport = getTransport();
  if (!transport) {
    console.log("SMTP: not configured (SMTP_HOST is empty); the worker logs emails instead of sending them.");
    return true;
  }
  try {
    await transport.verify();
    console.log(`SMTP: connected and signed in to ${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}.`);
  } catch (err) {
    console.error(`SMTP: FAILED - ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
  if (sendTo) {
    const info = await transport.sendMail({
      from: defaultFrom(),
      to: sendTo,
      subject: "Service Desk mail test",
      text: "This is a test email from the Service Desk mail check. No action is needed.",
    });
    console.log(`SMTP: test email accepted for ${sendTo} (${info.messageId}).`);
  }
  return true;
}

async function checkImap() {
  if (!process.env.IMAP_HOST) {
    console.log("IMAP: not configured (IMAP_HOST is empty); email-to-request is off.");
    return true;
  }
  const client = new ImapFlow({
    host: process.env.IMAP_HOST,
    port: Number(process.env.IMAP_PORT || 993),
    secure: (process.env.IMAP_SECURE ?? "true") !== "false",
    auth: { user: process.env.IMAP_USER ?? "", pass: process.env.IMAP_PASSWORD ?? "" },
    logger: false,
  });
  try {
    await client.connect();
    const mailbox = process.env.IMAP_MAILBOX || "INBOX";
    const status = await client.status(mailbox, { messages: true, unseen: true });
    if (!status) throw new Error(`mailbox "${mailbox}" not found`);
    console.log(`IMAP: signed in to ${process.env.IMAP_HOST}; ${mailbox} has ${status.messages ?? 0} messages, ${status.unseen ?? 0} unread.`);
    await client.logout();
    return true;
  } catch (err) {
    console.error(`IMAP: FAILED - ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

async function main() {
  const i = process.argv.indexOf("--send");
  const sendTo = i >= 0 ? (process.argv[i + 1] ?? null) : null;
  if (i >= 0 && !sendTo?.includes("@")) {
    console.error("Usage: npm run mail:check -- --send someone@example.com");
    process.exit(2);
  }
  const ok = [await checkSmtp(sendTo), await checkImap()].every(Boolean);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
