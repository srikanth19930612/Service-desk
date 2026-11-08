// Phase 159: mail servers set in Setup > Mail server settings. Saved servers win over the server
// configuration and clearing them falls back to it; passwords are sealed and never reach a new
// server without being typed again; the saved sender counts as the desk's own address; and a
// password that cannot be opened stops delivery without costing queued mail a try.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { incomingConfig, mailIdentity, outgoingConfig } from "@/lib/mail/config";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { enqueueEmail } from "@/lib/mail/outbox";
import { clearMailServer, MailServerError, mailServerInfo, ownAddresses, saveIncomingServer, saveOutgoingServer, supportAddress, testOutgoingServer } from "@/lib/mail/server";
import { processInboundEmails } from "@/lib/requests/inbound";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p159.int.test";
const P = "INTP159 ";
const SENDER = `desk${MARK}`;
let adminId = "";
let servers: Awaited<ReturnType<typeof getSetting<"mailServers">>>;
const keyBefore = process.env.SETTINGS_SECRET_KEY;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { subject: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  process.env.SETTINGS_SECRET_KEY = Buffer.alloc(32, 3).toString("base64");
  servers = await getSetting("mailServers");
  await saveSetting("mailServers", { outgoing: null, incoming: null });
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P159 Admin", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await saveSetting("mailServers", servers);
  process.env.SETTINGS_SECRET_KEY = keyBefore;
  await cleanup();
  await db.$disconnect();
});

const outgoing = { kind: "smtp" as const, host: "smtp.p159.test", port: "2525", security: "starttls" as const, user: "sender", password: "s3cret!", address: SENDER.toUpperCase() };
const incoming = { kind: "imap" as const, host: "imap.p159.test", port: "1143", security: "none" as const, user: "inbox@p159.test", password: "in-pass", mailbox: "Support" };

describe("saved mail servers", () => {
  it("win over the server configuration, and clearing them falls back to it", async () => {
    const envOut = await outgoingConfig();
    await saveOutgoingServer(outgoing, adminId);
    await saveIncomingServer(incoming, adminId);
    expect(await outgoingConfig()).toEqual({ kind: "smtp", source: "setup", host: "smtp.p159.test", port: 2525, security: "starttls", user: "sender", password: "s3cret!", from: SENDER, address: SENDER });
    expect(await incomingConfig()).toEqual({ kind: "imap", source: "setup", host: "imap.p159.test", port: 1143, security: "none", user: "inbox@p159.test", password: "in-pass", mailbox: "Support" });
    expect(await supportAddress()).toBe(SENDER);

    // Sealed in the database, and never part of what the page gets.
    const stored = await getSetting("mailServers");
    expect((stored.outgoing as { password: string } | null)?.password).toMatch(/^v1:/);
    expect(JSON.stringify(stored)).not.toContain("s3cret!");
    const info = await mailServerInfo();
    expect(JSON.stringify(info)).not.toContain((stored.outgoing as { password: string }).password);
    expect(info.outgoing).toMatchObject({ source: "setup", passwordSaved: true, address: SENDER });

    await clearMailServer("outgoing", adminId);
    await clearMailServer("incoming", adminId);
    expect(await outgoingConfig()).toEqual(envOut);
    expect((await mailServerInfo()).outgoing?.source ?? "env").toBe("env");
  });

  it("keep the saved password only for the same server, port and user name", async () => {
    await saveOutgoingServer(outgoing, adminId);
    // Same server, password left empty: kept.
    await saveOutgoingServer({ ...outgoing, password: "", address: `other${MARK}` }, adminId);
    expect(((await outgoingConfig()) as { password?: string } | null)?.password).toBe("s3cret!");
    // Another server with the password left empty: refused, for saving and for testing alike.
    // Nor over a connection with less protection.
    for (const call of [
      () => saveOutgoingServer({ ...outgoing, host: "evil.p159.test", password: "" }, adminId),
      () => testOutgoingServer({ ...outgoing, host: "evil.p159.test", password: "" }),
      () => testOutgoingServer({ ...outgoing, security: "none" as never, password: "" }),
    ]) {
      const err = await call().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(MailServerError);
      expect((err as MailServerError).fieldErrors?.password).toEqual(["Enter the password again: the server, port, security or user name changed."]);
    }
    await expect(saveOutgoingServer({ ...outgoing, user: "someone", password: "" }, adminId)).rejects.toThrow(MailServerError);
    expect(((await outgoingConfig()) as { host?: string } | null)?.host).toBe("smtp.p159.test");
    // No sign-in: no password kept at all.
    await saveOutgoingServer({ ...outgoing, user: "", password: "" }, adminId);
    expect(((await getSetting("mailServers")).outgoing as { password: string } | null)?.password).toBe("");
    await clearMailServer("outgoing", adminId);
  });

  it("check what is typed", async () => {
    const errors = async (input: typeof outgoing) => ((await saveOutgoingServer(input, adminId).catch((e: unknown) => e)) as MailServerError).fieldErrors;
    expect(await errors({ ...outgoing, host: "https://smtp.x" })).toHaveProperty("host");
    expect(await errors({ ...outgoing, port: "70000" })).toHaveProperty("port");
    expect(await errors({ ...outgoing, address: "nobody" })).toHaveProperty("address");
    await expect(saveIncomingServer({ ...incoming, user: "" }, adminId)).rejects.toThrow(MailServerError);
    expect((await getSetting("mailServers")).outgoing).toBeNull();
  });

  it("need the key to keep a password", async () => {
    process.env.SETTINGS_SECRET_KEY = "";
    try {
      const err = (await saveOutgoingServer(outgoing, adminId).catch((e: unknown) => e)) as MailServerError;
      expect(err.fieldErrors?.password?.[0]).toContain("SETTINGS_SECRET_KEY");
      // A server without sign-in needs no key.
      await saveOutgoingServer({ ...outgoing, user: "", password: "" }, adminId);
    } finally {
      process.env.SETTINGS_SECRET_KEY = Buffer.alloc(32, 3).toString("base64");
      await clearMailServer("outgoing", adminId);
    }
  });

  it("report a server that refuses the connection, quickly and without saving", async () => {
    const r = await testOutgoingServer({ ...outgoing, host: "127.0.0.1", port: "1", user: "" });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Outgoing: failed \(/);
    expect((await getSetting("mailServers")).outgoing).toBeNull();
  }, 30_000);
});

describe("the saved sender", () => {
  it("is the desk's own address: mail from it never becomes a request", async () => {
    await saveOutgoingServer(outgoing, adminId);
    await saveIncomingServer(incoming, adminId);
    try {
      expect(await ownAddresses()).toEqual(expect.arrayContaining([SENDER, "inbox@p159.test"]));
      expect(await mailIdentity()).toMatchObject({ address: SENDER, incomingUser: "inbox@p159.test" });
      const own = await db.emailMessage.create({
        data: { direction: "INBOUND", status: "RECEIVED", messageId: `<own-${Date.now()}@p159>`, fromAddress: SENDER, toAddresses: [SENDER], subject: `${P}We received your request`, textBody: "Thanks", headers: {} },
      });
      await processInboundEmails();
      const row = await db.emailMessage.findUniqueOrThrow({ where: { id: own.id } });
      expect([row.status, row.entityId]).toEqual(["IGNORED", null]);
    } finally {
      await clearMailServer("outgoing", adminId);
      await clearMailServer("incoming", adminId);
    }
  });
});

describe("a saved password that cannot be opened", () => {
  it("stops delivery without claiming queued mail", async () => {
    await saveOutgoingServer(outgoing, adminId);
    const all = await getSetting("mailServers");
    await saveSetting("mailServers", { ...all, outgoing: { ...(all.outgoing as Extract<typeof all.outgoing, { kind: "smtp" }>), password: "v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" } });
    const queued = await enqueueEmail({ to: [`someone${MARK}`], subject: `${P}held`, text: "Hi" });
    try {
      const r = await deliverQueuedEmails(5000);
      expect(r).toMatchObject({ processed: 0, sent: 0 });
      expect(r.skipped).toContain("another key");
      const row = await db.emailMessage.findUniqueOrThrow({ where: { id: queued!.id } });
      expect([row.status, row.attempts]).toEqual(["QUEUED", 0]);
    } finally {
      await db.emailMessage.deleteMany({ where: { id: queued!.id } });
      await clearMailServer("outgoing", adminId);
    }
  });
});
