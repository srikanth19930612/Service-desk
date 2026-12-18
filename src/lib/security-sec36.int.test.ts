// SEC-36: a mail server set in Setup was checked when it was saved or tested, by its name's address
// at that moment. The worker looked the name up again for every connection and went wherever it led
// by then: this server, or a cloud's metadata service. Now each connection looks the name up once,
// checks every address and goes to exactly those. Tried with small servers on this machine, which
// in production no mail server set in Setup may be.
import net, { type AddressInfo, type Server, type Socket } from "node:net";
import tls from "node:tls";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { imapOptions, smtpOptions } from "@/lib/mail/config";
import { deliverQueuedEmails, getTransport } from "@/lib/mail/deliver";
import { pollMailbox } from "@/lib/mail/inbound";
import { checkMailServers, testOutgoingServer } from "@/lib/mail/server";
import { addressVerdict, MAIL_HOST_MESSAGE, mailHostError, mailLiteralError } from "@/lib/net/address-guard";
import { sealSecret } from "@/lib/secret-box";
import { getSetting, saveSetting } from "@/lib/settings";

// The DNS of a made-up name, answering differently from one lookup to the next.
const dns = vi.hoisted(() => ({ answers: [] as string[][], asked: 0 }));
vi.mock("node:dns", async (original) => {
  const real = await original<typeof import("node:dns")>();
  const lookup = (host: string, options: unknown, callback: (err: Error | null, list?: { address: string; family: number }[]) => void) => {
    if (host !== "mail.sec36.test") return (real.lookup as unknown as (...a: unknown[]) => void)(host, options, callback);
    dns.asked++;
    const list = dns.answers.length > 1 ? dns.answers.shift()! : dns.answers[0];
    setImmediate(() => callback(null, list.map((address) => ({ address, family: net.isIP(address) }))));
  };
  return { ...real, default: { ...real, lookup }, lookup };
});

const MARK = "@sec36.int.test";
const NAME = "mail.sec36.test";
const env = process.env as Record<string, string | undefined>;
const KEYS = ["NODE_ENV", "WEBHOOK_ALLOWED_HOSTS", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SETTINGS_SECRET_KEY"] as const;
const before = Object.fromEntries(KEYS.map((k) => [k, env[k]]));
let serversBefore: Awaited<ReturnType<typeof getSetting<"mailServers">>>;

const open = new Set<Socket>();
const listen = (server: Server) => new Promise<number>((done) => server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)));

/** A mail server that takes everything, and keeps what it was sent. */
const seen = { connections: 0, mails: [] as string[] };
const smtp = net.createServer((socket) => {
  seen.connections++;
  open.add(socket);
  socket.on("error", () => undefined);
  let data: string | null = null;
  let rest = "";
  socket.write("220 sec36\r\n");
  socket.on("data", (chunk) => {
    rest += chunk.toString();
    for (let i = rest.indexOf("\r\n"); i >= 0; i = rest.indexOf("\r\n")) {
      const line = rest.slice(0, i);
      rest = rest.slice(i + 2);
      if (data !== null) {
        if (line === ".") {
          seen.mails.push(data);
          data = null;
          socket.write("250 kept\r\n");
        } else data += `${line}\n`;
      } else if (/^DATA/i.test(line)) {
        data = "";
        socket.write("354 go on\r\n");
      } else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
      else socket.write("250 ok\r\n");
    }
  });
});
let port = 0;

/** The server as saved in Setup, put there directly: its name led somewhere else when it was saved. */
const savedOutgoing = (host: string, security: "none" | "ssl" = "none", at = port) =>
  saveSetting("mailServers", { ...serversBefore, outgoing: { kind: "smtp", host, port: at, security, user: "", password: "", address: `desk${MARK}` } } as never);
const savedIncoming = (host: string, security: "none" | "ssl" = "none", at = port) =>
  saveSetting("mailServers", { ...serversBefore, incoming: { kind: "imap", host, port: at, security, user: "desk", password: sealSecret("not-real"), mailbox: "INBOX" } } as never);

/** Queued before any other, so a batch of one is this mail. */
const queued = (subject: string) =>
  db.emailMessage.create({ data: { direction: "OUTBOUND", status: "QUEUED", fromAddress: `desk${MARK}`, toAddresses: [`someone${MARK}`], subject, textBody: "Hello", createdAt: new Date(0), sendAfter: new Date(0) } });
const mailNow = (id: string) => db.emailMessage.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  serversBefore = await getSetting("mailServers");
  port = await listen(smtp);
});

beforeEach(() => {
  env.NODE_ENV = "production";
  env.SETTINGS_SECRET_KEY = Buffer.alloc(32, 7).toString("base64");
  delete env.WEBHOOK_ALLOWED_HOSTS;
  Object.assign(seen, { connections: 0, mails: [] });
  Object.assign(dns, { answers: [], asked: 0 });
});

afterEach(async () => {
  for (const k of KEYS) if (before[k] === undefined) delete env[k]; else env[k] = before[k];
  await db.emailMessage.deleteMany({ where: { fromAddress: { endsWith: MARK } } });
  await saveSetting("mailServers", serversBefore);
});

afterAll(() => {
  for (const s of open) s.destroy();
  smtp.close();
});

describe("a name that leads to this server by the time of the connection", () => {
  it.each(["localhost", "127.0.0.1"])("sends no mail to %s: it stays queued, with the reason", async (host) => {
    await savedOutgoing(host);
    const mail = await queued(`SEC-36 ${host}`);
    await deliverQueuedEmails(1);
    expect(seen).toEqual({ connections: 0, mails: [] });
    const now = await mailNow(mail.id);
    expect(now).toMatchObject({ status: "QUEUED", attempts: 1 });
    expect(now.lastError).toContain(MAIL_HOST_MESSAGE);
  });

  it.each([
    ["localhost", "none"],
    ["localhost", "ssl"],
    ["127.0.0.1", "none"],
  ] as const)("is not asked for mail at %s (%s)", async (host, security) => {
    await savedIncoming(host, security);
    await expect(pollMailbox()).rejects.toThrow(MAIL_HOST_MESSAGE);
    expect(seen.connections).toBe(0);
  });

  it("is not reached by the check of the saved servers either", async () => {
    await savedOutgoing("localhost");
    const r = await checkMailServers();
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toContain(MAIL_HOST_MESSAGE);
    expect(seen.connections).toBe(0);
  });

  it("is refused when the name's DNS changes between the check of the form and the connection", async () => {
    dns.answers = [["203.0.113.7"], ["127.0.0.1"]];
    const r = await testOutgoingServer({ kind: "smtp", host: NAME, port, security: "none", user: "", password: "", address: `desk${MARK}` } as never);
    expect(dns.asked).toBe(2);
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining(MAIL_HOST_MESSAGE) });
    expect(seen.connections).toBe(0);
  });

  it("is refused when only one of its addresses is this server", async () => {
    dns.answers = [["203.0.113.7", "127.0.0.1"]];
    await savedOutgoing(NAME);
    const mail = await queued("SEC-36 two addresses");
    await deliverQueuedEmails(1);
    expect((await mailNow(mail.id)).lastError).toContain(MAIL_HOST_MESSAGE);
    expect(seen.connections).toBe(0);
  });
});

describe("a server that may be used", () => {
  it("gets the mail, at the address that was checked, with one lookup", async () => {
    // Only this test's DNS knows the name: a second lookup of any other kind would find nothing.
    env.WEBHOOK_ALLOWED_HOSTS = "127.0.0.1";
    dns.answers = [["127.0.0.1"]];
    await savedOutgoing(NAME);
    const mail = await queued("SEC-36 arrives");
    await deliverQueuedEmails(1);
    expect(await mailNow(mail.id)).toMatchObject({ status: "SENT", lastError: null });
    expect(seen.mails).toHaveLength(1);
    expect(seen.mails[0]).toContain("Subject: SEC-36 arrives");
    expect(dns.asked).toBe(1);
  });

  it("set by the server's owner (SMTP_HOST) may still be on this machine", async () => {
    await saveSetting("mailServers", { ...serversBefore, outgoing: null });
    Object.assign(env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(port) });
    delete env.SMTP_USER;
    const mail = await queued("SEC-36 from the configuration");
    await deliverQueuedEmails(1);
    expect(await mailNow(mail.id)).toMatchObject({ status: "SENT" });
    expect(seen.mails).toHaveLength(1);
  });

  it("does not share a connection between Setup and the server's configuration", async () => {
    await savedOutgoing("mail.example.com", "ssl", 465);
    const fromSetup = await getTransport();
    expect(await getTransport()).toBe(fromSetup);
    await saveSetting("mailServers", { ...serversBefore, outgoing: null });
    Object.assign(env, { SMTP_HOST: "mail.example.com", SMTP_PORT: "465" });
    delete env.SMTP_USER;
    expect(await getTransport()).not.toBe(fromSetup);
  });

  it("that cannot be reached fails as before, with its own message", async () => {
    env.WEBHOOK_ALLOWED_HOSTS = "127.0.0.1";
    const closed = net.createServer();
    const unused = await listen(closed);
    await new Promise((done) => closed.close(done));
    await savedOutgoing("127.0.0.1", "none", unused);
    const r = await checkMailServers();
    expect(r.lines[0]).toMatch(/failed \(.*ECONNREFUSED/);
  });

  it("is asked for a certificate in its own name, not the address's", async () => {
    const names: string[] = [];
    const secure = tls.createServer({ SNICallback: (name, done) => (names.push(name), done(new Error("enough"))) });
    secure.on("tlsClientError", () => undefined);
    const at = await listen(secure);
    env.WEBHOOK_ALLOWED_HOSTS = "127.0.0.1";
    dns.answers = [["127.0.0.1"]];
    try {
      await savedOutgoing(NAME, "ssl", at);
      expect((await checkMailServers()).lines[0]).toContain("failed");
      await savedIncoming(NAME, "ssl", at);
      await expect(pollMailbox()).rejects.toThrow();
      expect(names).toEqual([NAME, NAME]);
    } finally {
      secure.close();
    }
  });
});

describe("the rule", () => {
  const prod = { NODE_ENV: "production" };

  it("covers where clouds answer, however the address is written", async () => {
    for (const ip of ["169.254.169.254", "168.63.129.16", "fd00:ec2::254", "64:ff9b::a9fe:a9fe", "64:ff9b::127.0.0.1", "[::ffff:169.254.169.254]", "fe80::1%eth0"]) {
      expect(mailLiteralError(ip, prod), ip).toBe(MAIL_HOST_MESSAGE);
      expect(await mailHostError(ip, prod), ip).toBe(MAIL_HOST_MESSAGE);
    }
    expect(addressVerdict("168.63.129.16")).toBe("internal");
  });

  it("still lets a mail server be on the internal network", () => {
    for (const host of ["10.0.0.25", "192.168.1.10", "fd00::25", "203.0.113.7", "64:ff9b::a00:19", "mail.example.com"]) expect(mailLiteralError(host, prod), host).toBeNull();
  });

  it("applies to servers set in Setup, in production", () => {
    const c = { host: "mail.example.com", port: 587, security: "none" as const, user: "u", password: "p" };
    expect(smtpOptions({ ...c, source: "setup" }).getSocket).toBeTypeOf("function");
    expect(smtpOptions(c).getSocket).toBeTypeOf("function");
    expect(imapOptions({ ...c, source: "setup" }).tls?.lookup).toBeTypeOf("function");
    expect(smtpOptions({ ...c, source: "env" }).getSocket).toBeUndefined();
    expect(imapOptions({ ...c, source: "env" }).tls).toBeUndefined();
    env.NODE_ENV = "development";
    expect(smtpOptions({ ...c, source: "setup" }).getSocket).toBeUndefined();
    expect(imapOptions({ ...c, source: "setup" }).tls).toBeUndefined();
  });
});
