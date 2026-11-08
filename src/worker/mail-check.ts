// Checks the mail settings in use (those saved in Setup > Mail server settings: a server or
// Microsoft 365; else SMTP_* and IMAP_*) without touching any request:
//   npm run mail:check                       sign in to both sides, report, send nothing
//   npm run mail:check -- --send you@x.com   also send one test email to that address
import "dotenv/config";
import { outgoingConfig } from "@/lib/mail/config";
import { transportFor } from "@/lib/mail/deliver";
import { checkMailServers } from "@/lib/mail/server";

async function main() {
  const i = process.argv.indexOf("--send");
  const sendTo = i >= 0 ? (process.argv[i + 1] ?? null) : null;
  if (i >= 0 && !sendTo?.includes("@")) {
    console.error("Usage: npm run mail:check -- --send someone@example.com");
    process.exit(2);
  }
  const { ok, lines } = await checkMailServers();
  for (const line of lines) (line.includes("failed") ? console.error : console.log)(line);
  if (sendTo && ok) {
    const config = await outgoingConfig();
    if (!config) console.log("Nothing sent: no outgoing server is set.");
    else {
      const transport = transportFor(config);
      const info = await transport.sendMail({
        from: config.from,
        to: sendTo,
        subject: "Service Desk mail test",
        text: "This is a test email from the Service Desk mail check. No action is needed.",
      });
      console.log(`Test email accepted for ${sendTo} (${info.messageId}).`);
      transport.close();
    }
  }
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
