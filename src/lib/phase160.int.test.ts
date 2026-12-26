// Phase 160: Microsoft 365 through Microsoft Graph, against a stand-in for Microsoft's sign-in and
// Graph started in this process (the addresses are moved there with MICROSOFT_LOGIN_URL and
// MICROSOFT_GRAPH_URL, which only the server configuration can set). Mail is sent as MIME with
// Bcc kept, sent without its file when that is refused (Phase 453), read from a folder and marked read once stored; the
// client secret stays with its app; Phase 159's saved servers still read back.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { incomingConfig, mailIdentity, outgoingConfig } from "@/lib/mail/config";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { forgetGraphTokens } from "@/lib/mail/graph";
import { pollMailbox } from "@/lib/mail/inbound";
import { enqueueEmail } from "@/lib/mail/outbox";
import { clearMailServer, MailServerError, ownAddresses, saveIncomingServer, saveOutgoingServer, testIncomingServer, testOutgoingServer } from "@/lib/mail/server";
import { processInboundEmails } from "@/lib/requests/inbound";
import { getSetting, saveSetting } from "@/lib/settings";
import { removeFiles, saveBuffer, type StoredFile } from "@/lib/storage";

const MARK = "@p160.int.test";
const P = "INTP160 ";
const MAILBOX = `helpdesk${MARK}`;
const TENANT = "contoso.onmicrosoft.com";
const CLIENT = "11111111-2222-3333-4444-555555555555";
const SECRET = "app-secret-value";
let adminId = "";
let saved: Awaited<ReturnType<typeof getSetting<"mailServers">>>;
const envBefore = { key: process.env.SETTINGS_SECRET_KEY, login: process.env.MICROSOFT_LOGIN_URL, graph: process.env.MICROSOFT_GRAPH_URL };

// ---- The stand-in --------------------------------------------------------------------------
let server: Server;
const sent: string[] = [];
const markedRead: string[] = [];
let inbox: { id: string; mime: string; read: boolean }[] = [];
let throttle = false;

const jwt = (roles: string[]) => `e30.${Buffer.from(JSON.stringify({ roles })).toString("base64url")}.sig`;
const bodyOf = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });

async function standIn(req: IncomingMessage, res: import("node:http").ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const body = await bodyOf(req);
  if (url.pathname === `/${TENANT}/oauth2/v2.0/token`) {
    const form = new URLSearchParams(body);
    if (form.get("client_secret") !== SECRET) return json(401, { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided.\r\nTrace ID: x" });
    if (form.get("scope") !== `${process.env.MICROSOFT_GRAPH_URL}/.default` || form.get("grant_type") !== "client_credentials") return json(400, { error: "invalid_request" });
    return json(200, { access_token: jwt(["Mail.Send", "Mail.ReadWrite"]), expires_in: 3600 });
  }
  if (req.headers.authorization !== `Bearer ${jwt(["Mail.Send", "Mail.ReadWrite"])}`) return json(401, { error: { code: "InvalidAuthenticationToken" } });
  const user = `/v1.0/users/${encodeURIComponent(MAILBOX)}`;
  if (url.pathname === `${user}/sendMail` && req.method === "POST") {
    sent.push(Buffer.from(body, "base64").toString("utf8"));
    res.writeHead(202);
    return res.end();
  }
  if (url.pathname === `${user}/mailFolders` && url.searchParams.get("$filter") === "displayName eq 'Support'") return json(200, { value: [{ id: "F-SUPPORT" }] });
  if (url.pathname === `${user}/mailFolders` || url.pathname === `${user}/mailFolders/inbox/childFolders`) return json(200, { value: [] });
  if (url.pathname === `${user}/mailFolders/F-SUPPORT`) return json(200, { displayName: "Support", unreadItemCount: inbox.filter((m) => !m.read).length });
  if (url.pathname === `${user}/mailFolders/F-SUPPORT/messages`) {
    if (throttle) return json(429, { error: { code: "ApplicationThrottled" } });
    return json(200, { value: inbox.filter((m) => !m.read).map((m, i) => ({ id: m.id, receivedDateTime: `2026-11-07T10:0${i}:00Z` })) });
  }
  const one = url.pathname.match(new RegExp(`^${user.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/messages/([^/]+)(/\\$value)?$`));
  if (one) {
    const m = inbox.find((x) => x.id === decodeURIComponent(one[1]));
    if (!m) return json(404, { error: { message: "not found" } });
    if (one[2]) {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end(m.mime);
    }
    if (req.method === "PATCH" && JSON.parse(body).isRead === true) {
      m.read = true;
      markedRead.push(m.id);
      return json(200, {});
    }
  }
  json(404, { error: { message: `no stand-in for ${req.method} ${url.pathname}` } });
}

const graphOut = { kind: "graph" as const, tenant: TENANT, clientId: CLIENT, secret: SECRET, mailbox: MAILBOX.toUpperCase() };
const graphIn = { ...graphOut, folder: "Support" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: reqs.map((r) => r.id) } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ subject: { startsWith: P } }, { entityId: { in: reqs.map((r) => r.id) } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  server = createServer((req, res) => void standIn(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.MICROSOFT_LOGIN_URL = base;
  process.env.MICROSOFT_GRAPH_URL = base;
  process.env.SETTINGS_SECRET_KEY = Buffer.alloc(32, 5).toString("base64");
  await cleanup();
  saved = await getSetting("mailServers");
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P160 Admin", userType: "TECHNICIAN" } })).id;
});

beforeEach(async () => {
  sent.length = 0;
  markedRead.length = 0;
  inbox = [];
  throttle = false;
  forgetGraphTokens();
  await saveSetting("mailServers", { outgoing: null, incoming: null });
});

afterAll(async () => {
  await saveSetting("mailServers", saved);
  process.env.SETTINGS_SECRET_KEY = envBefore.key;
  process.env.MICROSOFT_LOGIN_URL = envBefore.login;
  process.env.MICROSOFT_GRAPH_URL = envBefore.graph;
  server.close();
  await cleanup();
  await db.$disconnect();
});

describe("servers saved before Microsoft 365 came", () => {
  it("still read back as SMTP and IMAP", async () => {
    await db.setting.update({
      where: { key: "mailServers" },
      data: {
        value: {
          outgoing: { host: "smtp.old.test", port: 587, security: "starttls", user: "", password: "", address: `old${MARK}` },
          incoming: { host: "imap.old.test", port: 993, security: "ssl", user: "u", password: "", mailbox: "INBOX" },
        },
      },
    });
    const s = await getSetting("mailServers");
    expect([s.outgoing?.kind, s.incoming?.kind]).toEqual(["smtp", "imap"]);
    expect((await outgoingConfig())?.address).toBe(`old${MARK}`);
  });
});

describe("sending through Microsoft 365", () => {
  it("signs the app in on Test connection, and passes Entra's reason on", async () => {
    expect(await testOutgoingServer(graphOut)).toEqual({ ok: true, message: `Outgoing: Microsoft 365 signed the app in for ${MAILBOX}. The app holds Mail.Send.` });
    const wrong = await testOutgoingServer({ ...graphOut, secret: "nope" });
    expect(wrong.ok).toBe(false);
    expect(wrong.message).toBe("Outgoing: failed (Microsoft sign-in refused the app: AADSTS7000215: Invalid client secret provided.).");
  });

  it("sends queued mail as MIME from the mailbox, Bcc kept", async () => {
    await saveOutgoingServer(graphOut, adminId);
    expect(await outgoingConfig()).toMatchObject({ kind: "graph", source: "setup", from: MAILBOX, address: MAILBOX });
    const queued = await enqueueEmail({ to: [`someone${MARK}`], bcc: [`hidden${MARK}`], subject: `${P}hello`, text: "Hi there" });
    await deliverQueuedEmails(5000);
    const mime = sent.find((m) => m.includes(`${P}hello`))!;
    expect(mime).toMatch(new RegExp(`^From: .*${MAILBOX.replace(/[.@]/g, "\\$&")}`, "m"));
    expect(mime).toMatch(new RegExp(`^Bcc: hidden${MARK.replace(/[.@]/g, "\\$&")}`, "m"));
    expect(mime).toContain("Hi there");
    const row = await db.emailMessage.findUniqueOrThrow({ where: { id: queued!.id } });
    expect(row.status).toBe("SENT");
    // The mailbox is the desk's own address.
    expect(await mailIdentity()).toMatchObject({ address: MAILBOX });
  });

  it("sends a mail without its large file when Microsoft 365 takes no draft, naming the file", async () => {
    await saveOutgoingServer(graphOut, adminId);
    const file = await saveBuffer("big.bin", "application/octet-stream", Buffer.alloc(3_500_000, 1));
    const queued = await enqueueEmail({ to: [`someone${MARK}`], subject: `${P}big`, text: "Attached", attachments: [file] });
    await deliverQueuedEmails(5000);
    const row = await db.emailMessage.findUniqueOrThrow({ where: { id: queued!.id } });
    expect([row.status, row.attempts]).toEqual(["SENT", 1]);
    expect(row.lastError).toContain("Sent without files Microsoft 365 did not take: big.bin");
    expect(sent.find((m) => m.includes(`${P}big`))).toContain("Not attached (too large for email): big.bin.");
  });

  it("fails a mail whose words alone are too large at once, saying why", async () => {
    await saveOutgoingServer(graphOut, adminId);
    const queued = await enqueueEmail({ to: [`someone${MARK}`], subject: `${P}long`, text: "word ".repeat(700_000) });
    await deliverQueuedEmails(5000);
    const row = await db.emailMessage.findUniqueOrThrow({ where: { id: queued!.id } });
    expect([row.status, row.attempts]).toEqual(["FAILED", 1]);
    expect(row.lastError).toContain("over Microsoft Graph's 4 MB per mail");
    expect(sent.some((m) => m.includes(`${P}long`))).toBe(false);
  });

  it("keeps the client secret only for the same tenant, app and mailbox", async () => {
    await saveOutgoingServer(graphOut, adminId);
    const stored = await getSetting("mailServers");
    expect(JSON.stringify(stored)).not.toContain(SECRET);
    await saveOutgoingServer({ ...graphOut, secret: "" }, adminId);
    expect(await testOutgoingServer({ ...graphOut, secret: "" })).toMatchObject({ ok: true });
    for (const changed of [{ tenant: "other.onmicrosoft.com" }, { clientId: "99999999-2222-3333-4444-555555555555" }, { mailbox: `other${MARK}` }]) {
      const err = (await testOutgoingServer({ ...graphOut, ...changed, secret: "" }).catch((e: unknown) => e)) as MailServerError;
      expect(err.fieldErrors?.secret).toEqual(["Enter the client secret again: the tenant, application or mailbox changed."]);
    }
    // Switching to an SMTP server never takes the secret as its password.
    const err = (await saveOutgoingServer({ kind: "smtp", host: "smtp.x.test", port: "587", security: "starttls", user: "someone", password: "", address: MAILBOX }, adminId).catch((e: unknown) => e)) as MailServerError;
    expect(err.fieldErrors?.password).toEqual(["Enter the password."]);
    await clearMailServer("outgoing", adminId);
  });
});

const mime = (subject: string, from: string, id: string) =>
  [`From: P160 Person <${from}>`, `To: ${MAILBOX}`, `Subject: ${subject}`, `Message-ID: <${id}@p160.test>`, "Content-Type: text/plain; charset=utf-8", "", "The printer is jammed."].join("\r\n");

describe("reading through Microsoft 365", () => {
  it("reads unread mail from the folder, marks it read once stored, and turns it into requests", async () => {
    await saveIncomingServer(graphIn, adminId);
    expect(await incomingConfig()).toMatchObject({ kind: "graph", folder: "Support", user: MAILBOX });
    expect(await testIncomingServer({ ...graphIn, secret: "" })).toEqual({ ok: true, message: `Incoming: signed in to Microsoft 365; 0 unread in Support of ${MAILBOX}.` });
    const stamp = Date.now().toString(36);
    inbox = [
      { id: "m1", mime: mime(`${P}Printer ${stamp}`, `person${MARK}`, `a-${stamp}`), read: false },
      { id: "m2", mime: mime(`${P}We received your request`, MAILBOX, `b-${stamp}`), read: false },
    ];
    expect(await pollMailbox()).toEqual({ stored: 2 });
    expect(markedRead).toEqual(["m1", "m2"]);
    // Nothing unread is left, so nothing more is stored.
    expect(await pollMailbox()).toEqual({ stored: 0 });

    expect(await ownAddresses()).toContain(MAILBOX);
    await processInboundEmails();
    const rows = await db.emailMessage.findMany({ where: { messageId: { in: [`<a-${stamp}@p160.test>`, `<b-${stamp}@p160.test>`] } }, orderBy: { subject: "asc" } });
    const printer = rows.find((r) => r.subject.includes("Printer"))!;
    const own = rows.find((r) => r.subject.includes("received"))!;
    expect(printer.status).toBe("PROCESSED");
    expect(printer.entityId).toBeTruthy();
    // Mail from the desk's own mailbox never becomes a request.
    expect([own.status, own.entityId]).toEqual(["IGNORED", null]);
  });

  it("leaves a mail whose files wait for the malware scanner unread, and reads the mails after it", async () => {
    await saveIncomingServer(graphIn, adminId);
    const stamp = `w${Date.now().toString(36)}`;
    const withFile = (id: string) =>
      [`From: P160 Person <person${MARK}>`, `To: ${MAILBOX}`, `Subject: ${P}With a file ${id}`, `Message-ID: <${id}-${stamp}@p160.test>`, "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="b160"', "", "--b160", "Content-Type: text/plain", "", "See the file.", "--b160", "Content-Type: application/octet-stream", 'Content-Disposition: attachment; filename="scan.txt"', "Content-Transfer-Encoding: base64", "", Buffer.from("a file").toString("base64"), "--b160--", ""].join("\r\n");
    inbox = [
      { id: "w1", mime: withFile("w1"), read: false },
      { id: "w2", mime: mime(`${P}No file ${stamp}`, `person${MARK}`, `w2-${stamp}`), read: false },
      { id: "w3", mime: withFile("w3"), read: false },
    ];
    markedRead.length = 0;
    // A scanner that is not there (nothing listens on port 1), and files are to be refused then.
    const away = { enabled: true, host: "127.0.0.1", port: 1, whenDown: "refuse" as const };
    expect(await pollMailbox(50, away)).toEqual({ stored: 1, waiting: 2 });
    expect(markedRead).toEqual(["w2"]);
    expect(await db.emailMessage.count({ where: { messageId: { in: [`<w1-${stamp}@p160.test>`, `<w3-${stamp}@p160.test>`] } } })).toBe(0);
    // The scanner is back (here: switched off): the next reading takes both, whole.
    expect(await pollMailbox(50, { ...away, enabled: false })).toEqual({ stored: 2 });
    expect(markedRead).toEqual(["w2", "w1", "w3"]);
    const first = await db.emailMessage.findUniqueOrThrow({ where: { messageId: `<w1-${stamp}@p160.test>` } });
    const files = (first.headers as { attachments: StoredFile[] }).attachments;
    expect(files.map((f) => f.fileName)).toEqual(["scan.txt"]);
    const third = await db.emailMessage.findUniqueOrThrow({ where: { messageId: `<w3-${stamp}@p160.test>` } });
    await removeFiles([...files, ...(third.headers as { attachments: StoredFile[] }).attachments]);
    await db.emailMessage.deleteMany({ where: { messageId: { endsWith: `-${stamp}@p160.test>` } } });
  });

  it("leaves the rest for the next run when Microsoft asks to slow down", async () => {
    await saveIncomingServer(graphIn, adminId);
    throttle = true;
    expect(await pollMailbox()).toEqual({ skipped: "Microsoft Graph asked to slow down; the rest waits for the next run." });
  });

  it("says when the folder does not exist", async () => {
    const r = await testIncomingServer({ ...graphIn, folder: "Nowhere" });
    expect(r).toEqual({ ok: false, message: `Incoming: failed (folder "Nowhere" not found in ${MAILBOX}).` });
  });
});
