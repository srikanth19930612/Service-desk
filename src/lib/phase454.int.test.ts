// Phase 454: rights given to the Microsoft 365 app count at once. A token carries the rights of the
// moment it was issued and is kept for about an hour, so after Microsoft Graph refuses it (401 or
// 403) it is dropped and a new one asked for. Against a stand-in for Microsoft that, like the real
// one, judges the token it is shown and not what was granted since. The worker is a second copy of
// the mail code, with tokens of its own: a save in Setup only clears those of the web process.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { forgetGraphTokens } from "@/lib/mail/graph";
import { enqueueEmail } from "@/lib/mail/outbox";
import { saveIncomingServer, saveOutgoingServer, testIncomingServer, testOutgoingServer } from "@/lib/mail/server";
import { getSetting, saveSetting } from "@/lib/settings";
import { removeFiles, saveBuffer } from "@/lib/storage";

const MARK = "@p454.int.test";
const P = "INTP454 ";
const OLD = `old${MARK}`;
const NEW = `new${MARK}`;
const app = { kind: "graph" as const, tenant: "contoso.onmicrosoft.com", clientId: "11111111-2222-3333-4444-555555555555", secret: "s" };
const READ = ["read", "mark"];
let adminId = "";
let saved: Awaited<ReturnType<typeof getSetting<"mailServers">>>;
const envBefore = { key: process.env.SETTINGS_SECRET_KEY, login: process.env.MICROSOFT_LOGIN_URL, graph: process.env.MICROSOFT_GRAPH_URL };

// ---- The stand-in --------------------------------------------------------------------------
let server: Server;
/** What the app may do now, as "mailbox right" (read; mark: write to the mailbox; send). A token keeps those of its own moment. */
let granted: string[] = [];
let signIns = 0;
let secretGone = false;
let throttle = false;
/** Every request Graph got, as "METHOD right status". */
let asked: string[] = [];
let sent: string[] = [];
let inbox: { id: string; read: boolean }[] = [];

const grant = (mailbox: string, rights: string[]) => granted.push(...rights.map((r) => `${mailbox} ${r}`));

async function standIn(req: IncomingMessage, res: ServerResponse) {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  let body = "";
  for await (const part of req) body += part;
  const json = (status: number, value: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(value));
  };
  if (path.endsWith("/oauth2/v2.0/token")) {
    signIns++;
    if (secretGone) return json(401, { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided." });
    const payload = { id: signIns, rights: granted, roles: granted.some((g) => g.endsWith(" send")) ? ["Mail.Send"] : [] };
    return json(200, { access_token: `e30.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`, expires_in: 3600 });
  }
  // The address a large file is uploaded to: its permission is in it, and no token is shown.
  if (path === "/upload") {
    asked.push(`PUT upload ${req.headers.authorization ? "with a token" : "403"}`);
    return json(403, {});
  }
  const [, mailbox, rest] = path.match(/^\/v1\.0\/users\/([^/]+)\/(.+)$/)!;
  const right = rest === "sendMail" || rest.endsWith("/send") ? "send" : req.method === "GET" ? "read" : "mark";
  const { rights } = JSON.parse(Buffer.from(req.headers.authorization!.split(".")[1], "base64url").toString()) as { rights: string[] };
  const answer = (status: number, value: unknown) => {
    asked.push(`${req.method} ${right} ${status}`);
    json(status, value);
  };
  if (!rights.includes(`${mailbox} ${right}`)) return answer(403, { error: { code: "ErrorAccessDenied", message: "Access is denied." } });
  if (throttle) return answer(429, { error: { code: "ApplicationThrottled" } });
  if (right === "send") {
    sent.push(rest === "sendMail" ? Buffer.from(body, "base64").toString("utf8") : rest);
    return answer(202, {});
  }
  // A draft: made, given its files, or removed.
  if (rest.endsWith("/createUploadSession")) return answer(201, { uploadUrl: `${process.env.MICROSOFT_GRAPH_URL}/upload` });
  if (right === "mark" && req.method !== "PATCH") return answer(201, { id: "D1" });
  if (rest === "mailFolders/inbox") return answer(200, { displayName: "Inbox", unreadItemCount: inbox.filter((m) => !m.read).length });
  if (rest === "mailFolders/inbox/messages") return answer(200, { value: inbox.filter((m) => !m.read).map((m) => ({ id: m.id })) });
  const mail = inbox.find((m) => m.id === rest.split("/")[1])!;
  if (right === "mark") {
    mail.read = true;
    return answer(200, {});
  }
  asked.push(`${req.method} ${right} 200`);
  res.writeHead(200, { "content-type": "text/plain" });
  res.end([`From: person${MARK}`, `To: ${mailbox}`, `Subject: ${P}${mail.id}`, `Message-ID: <${mail.id}${MARK}>`, "", "Hello."].join("\r\n"));
}

// ---- The worker, and its clock -------------------------------------------------------------
let worker: { poll: () => Promise<unknown>; deliver: () => Promise<unknown>; forget: () => void };
const realNow = Date.now;
let ahead = 0;
const minutesPass = (n: number) => (ahead += n * 60_000);

/** One poll of the worker: how it ended, and how often it signed in. */
async function poll() {
  const before = signIns;
  const ended = await worker.poll().catch((err: Error) => err.message);
  return { ended, signIns: signIns - before };
}
const DENIED = "Microsoft Graph refused the request: Access is denied.";

async function cleanup() {
  await db.emailMessage.deleteMany({ where: { subject: { startsWith: P } } });
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  server = createServer((req, res) => void standIn(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.MICROSOFT_LOGIN_URL = base;
  process.env.MICROSOFT_GRAPH_URL = base;
  process.env.SETTINGS_SECRET_KEY = Buffer.alloc(32, 5).toString("base64");
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + ahead);
  vi.resetModules();
  const [inbound, deliver, graph] = [await import("@/lib/mail/inbound"), await import("@/lib/mail/deliver"), await import("@/lib/mail/graph")];
  worker = { poll: () => inbound.pollMailbox(), deliver: () => deliver.deliverQueuedEmails(5000), forget: graph.forgetGraphTokens };
  expect(graph.forgetGraphTokens).not.toBe(forgetGraphTokens);
  await cleanup();
  saved = await getSetting("mailServers");
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P454 Admin", userType: "TECHNICIAN" } })).id;
});

beforeEach(async () => {
  await db.emailMessage.deleteMany({ where: { subject: { startsWith: P } } });
  await saveSetting("mailServers", { outgoing: null, incoming: null });
  forgetGraphTokens();
  worker.forget();
  granted = [];
  signIns = 0;
  secretGone = false;
  throttle = false;
  asked = [];
  sent = [];
  inbox = [{ id: "m1", read: false }];
  ahead = 0;
});

afterAll(async () => {
  vi.restoreAllMocks();
  await saveSetting("mailServers", saved);
  process.env.SETTINGS_SECRET_KEY = envBefore.key;
  process.env.MICROSOFT_LOGIN_URL = envBefore.login;
  process.env.MICROSOFT_GRAPH_URL = envBefore.graph;
  server.close();
  await cleanup();
  await db.$disconnect();
});

describe("reading after the rights changed", () => {
  it("reads the mailbox on the next poll once the app may, after a refusal", async () => {
    await saveIncomingServer({ ...app, mailbox: NEW, folder: "Inbox" }, adminId);
    expect(await poll()).toEqual({ ended: DENIED, signIns: 1 });
    grant(NEW, READ);
    expect(await poll()).toEqual({ ended: { stored: 1 }, signIns: 1 });
  });

  it("reads a mailbox changed in Setup in the same poll, though the worker holds a token from before", async () => {
    grant(OLD, READ);
    await saveIncomingServer({ ...app, mailbox: OLD, folder: "Inbox" }, adminId);
    expect(await poll()).toEqual({ ended: { stored: 1 }, signIns: 1 });
    minutesPass(10);
    grant(NEW, READ);
    await saveIncomingServer({ ...app, mailbox: NEW, folder: "Inbox" }, adminId);
    inbox = [{ id: "m2", read: false }];
    asked = [];
    expect(await poll()).toEqual({ ended: { stored: 1 }, signIns: 1 });
    expect(asked).toEqual(["GET read 403", "GET read 200", "GET read 200", "PATCH mark 200"]);
    // The new token is kept: the next poll needs no other.
    expect(await poll()).toEqual({ ended: { stored: 0 }, signIns: 0 });
  });
});

describe("a refusal that lasts", () => {
  it("signs in once per poll, and tries a second time only when the token was an older one", async () => {
    grant(OLD, READ);
    await saveIncomingServer({ ...app, mailbox: OLD, folder: "Inbox" }, adminId);
    await poll();
    await saveIncomingServer({ ...app, mailbox: NEW, folder: "Inbox" }, adminId);
    const tries = [];
    for (let i = 0; i < 3; i++) {
      minutesPass(1.1);
      asked = [];
      tries.push([await poll(), asked.length]);
    }
    expect(tries).toEqual([
      [{ ended: DENIED, signIns: 1 }, 2],
      [{ ended: DENIED, signIns: 1 }, 1],
      [{ ended: DENIED, signIns: 1 }, 1],
    ]);
  });

  it("signs in once per poll too when only a later step is refused", async () => {
    grant(NEW, ["read"]);
    await saveIncomingServer({ ...app, mailbox: NEW, folder: "Inbox" }, adminId);
    for (let i = 0; i < 3; i++) {
      asked = [];
      expect(await poll()).toEqual({ ended: DENIED, signIns: 1 });
      expect(asked.filter((a) => a.startsWith("PATCH"))).toEqual(["PATCH mark 403"]);
      minutesPass(1);
    }
    // Kept once, however often it was read.
    expect(await db.emailMessage.count({ where: { subject: `${P}m1` } })).toBe(1);
  });
});

describe("Microsoft asking to slow down", () => {
  const SLOW = { skipped: "Microsoft Graph asked to slow down; the rest waits for the next run." };

  it("keeps the token and waits for the next run", async () => {
    grant(NEW, READ);
    await saveIncomingServer({ ...app, mailbox: NEW, folder: "Inbox" }, adminId);
    throttle = true;
    expect(await poll()).toEqual({ ended: SLOW, signIns: 1 });
    minutesPass(5);
    expect(await poll()).toEqual({ ended: SLOW, signIns: 0 });
    expect(asked).toEqual(["GET read 429", "GET read 429"]);
  });

  it("is heard on the second try as well", async () => {
    grant(OLD, READ);
    await saveIncomingServer({ ...app, mailbox: OLD, folder: "Inbox" }, adminId);
    await poll();
    minutesPass(5);
    grant(NEW, READ);
    await saveIncomingServer({ ...app, mailbox: NEW, folder: "Inbox" }, adminId);
    throttle = true;
    asked = [];
    expect(await poll()).toEqual({ ended: SLOW, signIns: 1 });
    expect(asked).toEqual(["GET read 403", "GET read 429"]);
  });
});

describe("sending after the rights changed", () => {
  it("sends a waiting mail at its first try, once, though the worker holds a token from before", async () => {
    grant(OLD, READ);
    await saveIncomingServer({ ...app, mailbox: OLD, folder: "Inbox" }, adminId);
    await poll();
    minutesPass(10);
    grant(NEW, ["send"]);
    await saveOutgoingServer({ ...app, mailbox: NEW }, adminId);
    const queued = await enqueueEmail({ to: [`someone${MARK}`], subject: `${P}hello`, text: "Hi there" });
    signIns = 0;
    await worker.deliver();
    const row = await db.emailMessage.findUniqueOrThrow({ where: { id: queued!.id } });
    expect([row.status, row.attempts, row.lastError]).toEqual(["SENT", 1, null]);
    expect(sent.filter((m) => m.includes(`${P}hello`))).toHaveLength(1);
    expect(signIns).toBe(1);
  });

  /** A mail with a file of this size, sent by a worker whose token is ten minutes old and may write, and send when `send`. */
  async function largeMail(size: number, send: boolean) {
    grant(NEW, send ? [...READ, "send"] : READ);
    await saveIncomingServer({ ...app, mailbox: NEW, folder: "Inbox" }, adminId);
    await poll();
    minutesPass(10);
    if (!send) grant(NEW, ["send"]);
    await saveOutgoingServer({ ...app, mailbox: NEW }, adminId);
    const file = await saveBuffer("Report.pdf", "application/pdf", Buffer.alloc(size, 1));
    const queued = await enqueueEmail({ to: [`someone${MARK}`], subject: `${P}large`, text: "Attached", attachments: [file] });
    signIns = 0;
    asked = [];
    await worker.deliver();
    await removeFiles([file]);
    return db.emailMessage.findUniqueOrThrow({ where: { id: queued!.id } });
  }

  it("sends a draft with a large file once, its file with it, when only the sending was refused", async () => {
    const row = await largeMail(2_700_000, false);
    expect([row.status, row.attempts, row.lastError]).toEqual(["SENT", 1, null]);
    expect(asked).toEqual(["POST mark 201", "POST mark 201", "POST send 403", "POST send 202"]);
    expect(sent).toEqual(["messages/D1/send"]);
    expect(signIns).toBe(1);
  });

  it("keeps the token when the address a file is uploaded to refuses: that has a permission of its own", async () => {
    const row = await largeMail(3_500_000, true);
    expect([row.status, row.attempts]).toEqual(["SENT", 1]);
    expect(row.lastError).toContain("Sent without files Microsoft 365 did not take: Report.pdf");
    expect(asked).toEqual(["POST mark 201", "POST mark 201", "PUT upload 403", "DELETE mark 201", "POST send 202"]);
    expect(signIns).toBe(0);
  });
});

describe("Test connection", () => {
  const incoming = { ...app, mailbox: NEW, folder: "Inbox" };
  const outgoing = { ...app, mailbox: NEW };

  it("answers from the rights of now, not from a token of a moment ago", async () => {
    expect(await testOutgoingServer(outgoing)).toMatchObject({ ok: true, message: expect.stringContaining("Mail.Send is not in its token") });
    grant(NEW, ["send"]);
    expect(await testOutgoingServer(outgoing)).toMatchObject({ ok: true, message: expect.stringContaining("The app holds Mail.Send.") });
    // That token cannot read; the next test does not lean on it.
    grant(NEW, ["read"]);
    expect(await testIncomingServer(incoming)).toEqual({ ok: true, message: `Incoming: signed in to Microsoft 365; 1 unread in Inbox of ${NEW}.` });
  });

  it("does not pass on a kept token when the secret no longer works", async () => {
    grant(NEW, ["read", "send"]);
    expect((await testIncomingServer(incoming)).ok).toBe(true);
    secretGone = true;
    for (const r of [await testIncomingServer(incoming), await testOutgoingServer(outgoing)]) {
      expect(r).toMatchObject({ ok: false, message: expect.stringContaining("AADSTS7000215") });
    }
  });
});
