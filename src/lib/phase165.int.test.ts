// Phase 165: go-live hardening against the database. In production, mail with no outgoing server
// waits in the queue instead of being marked sent, and a mail server on this machine or a
// link-local address is refused before any connection. NODE_ENV and the mail settings are put back.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliverQueuedEmails, logOnlyRefused, NO_SERVER } from "@/lib/mail/deliver";
import { MailServerError, testIncomingServer, testOutgoingServer } from "@/lib/mail/server";
import { MAIL_HOST_MESSAGE } from "@/lib/net/address-guard";
import { getSetting, saveSetting } from "@/lib/settings";

const env = process.env as Record<string, string | undefined>;
const before = { nodeEnv: env.NODE_ENV, smtp: env.SMTP_HOST };
let serversBefore: Awaited<ReturnType<typeof getSetting<"mailServers">>>;
const SUBJECT = `P165 waits for a server ${Date.now()}`;

beforeAll(async () => {
  serversBefore = await getSetting("mailServers");
});

afterEach(() => {
  env.NODE_ENV = before.nodeEnv;
  env.SMTP_HOST = before.smtp;
  if (before.smtp === undefined) delete env.SMTP_HOST;
});

afterAll(async () => {
  await saveSetting("mailServers", serversBefore);
  await db.emailMessage.deleteMany({ where: { subject: SUBJECT } });
});

describe("mail without an outgoing server", () => {
  it("waits in the queue in production, unclaimed and unsent", async () => {
    await saveSetting("mailServers", { ...serversBefore, outgoing: null });
    delete env.SMTP_HOST;
    env.NODE_ENV = "production";
    expect(logOnlyRefused()).toBe(true);
    const msg = await db.emailMessage.create({
      data: { direction: "OUTBOUND", status: "QUEUED", subject: SUBJECT, toAddresses: ["someone@example.com"], fromAddress: "desk@example.com", textBody: "Hello" },
    });
    expect(await deliverQueuedEmails()).toEqual({ processed: 0, sent: 0, skipped: NO_SERVER });
    expect(await db.emailMessage.findUniqueOrThrow({ where: { id: msg.id } })).toMatchObject({ status: "QUEUED", attempts: 0, sentAt: null });
  });

  it("is only logged outside production", () => {
    env.NODE_ENV = "development";
    expect(logOnlyRefused()).toBe(false);
  });
});

describe("mail servers in Setup (SEC-16)", () => {
  const smtp = { kind: "smtp" as const, port: 25, security: "none", user: "", password: "", address: "desk@example.com" };
  const imap = { kind: "imap" as const, port: 993, security: "ssl", user: "desk", password: "not-a-real-password", mailbox: "INBOX" };

  it("refuses this machine and link-local addresses in production, before connecting", async () => {
    env.NODE_ENV = "production";
    for (const host of ["127.0.0.1", "localhost", "169.254.169.254"]) {
      const out = await testOutgoingServer({ ...smtp, host } as never).catch((e) => e);
      expect(out, host).toBeInstanceOf(MailServerError);
      expect((out as MailServerError).message).toBe(MAIL_HOST_MESSAGE);
      const inc = await testIncomingServer({ ...imap, host } as never).catch((e) => e);
      expect((inc as MailServerError).message, host).toBe(MAIL_HOST_MESSAGE);
    }
  });

  it("still lets development test a mail server on this machine", async () => {
    env.NODE_ENV = "development";
    // Nothing listens on port 1: the test connects and fails, rather than being refused first.
    const r = await testOutgoingServer({ ...smtp, host: "127.0.0.1", port: 1 } as never);
    expect(r.ok).toBe(false);
    expect(r.message).not.toContain(MAIL_HOST_MESSAGE);
  });
});
