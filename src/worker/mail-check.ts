// Checks the mail servers in use (those saved in Setup > Mail server settings, else SMTP_* and
// IMAP_*) without touching any request:
//   npm run mail:check                       log in to SMTP and IMAP, report, send nothing
//   npm run mail:check -- --send you@x.com   also send one test email to that address
import "dotenv/config";
import { ImapFlow } from "imapflow";
import { imapOptions, incomingConfig, outgoingConfig } from "@/lib/mail/config";
import { transportFor } from "@/lib/mail/deliver";

const where = (source: "setup" | "env") => (source === "setup" ? "saved in Setup" : "server configuration");

async function checkSmtp(sendTo: string | null) {
  let config;
  try {
    config = await outgoingConfig();
  } catch (err) {
    console.error(`SMTP: FAILED - ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
  if (!config) {
    console.log("SMTP: not configured (none saved in Setup and SMTP_HOST is empty); the worker logs emails instead of sending them.");
    return true;
  }
  const transport = transportFor(config);
  try {
    await transport.verify();
    console.log(`SMTP: connected and signed in to ${config.host}:${config.port} (${where(config.source)}).`);
  } catch (err) {
    console.error(`SMTP: FAILED - ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
  if (sendTo) {
    const info = await transport.sendMail({
      from: config.from,
      to: sendTo,
      subject: "Service Desk mail test",
      text: "This is a test email from the Service Desk mail check. No action is needed.",
    });
    console.log(`SMTP: test email accepted for ${sendTo} (${info.messageId}).`);
  }
  transport.close();
  return true;
}

async function checkImap() {
  let config;
  try {
    config = await incomingConfig();
  } catch (err) {
    console.error(`IMAP: FAILED - ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
  if (!config) {
    console.log("IMAP: not configured (none saved in Setup and IMAP_HOST is empty); email-to-request is off.");
    return true;
  }
  const client = new ImapFlow(imapOptions(config));
  try {
    await client.connect();
    const status = await client.status(config.mailbox, { messages: true, unseen: true });
    if (!status) throw new Error(`mailbox "${config.mailbox}" not found`);
    console.log(`IMAP: signed in to ${config.host} (${where(config.source)}); ${config.mailbox} has ${status.messages ?? 0} messages, ${status.unseen ?? 0} unread.`);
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
