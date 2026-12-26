// Phase 453: a mail with files too large for one Microsoft Graph request goes as a draft whose files
// are added one by one. The stand-in keeps Microsoft's own rules: 4 MB per request, no upload session
// for a file under 3 MB, no token on an upload, pieces in order. When the files cannot go, the words
// still do, once, and name them in both halves of the mail.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { simpleParser } from "mailparser";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { forgetGraphTokens } from "@/lib/mail/graph";
import { enqueueEmail, renderEmailHtml, type OutgoingEmail } from "@/lib/mail/outbox";
import { saveOutgoingServer } from "@/lib/mail/server";
import { getSetting, saveSetting } from "@/lib/settings";
import { MAX_MAIL_ATTACHMENT_BYTES, removeFiles, saveBuffer, type StoredFile } from "@/lib/storage";

const MARK = "@p453.int.test";
const P = "INTP453 ";
const MAILBOX = `helpdesk${MARK}`;
const LIMIT = 4 * 1024 * 1024;
let adminId = "";
let base = "";
let saved: Awaited<ReturnType<typeof getSetting<"mailServers">>>;
const envBefore = { key: process.env.SETTINGS_SECRET_KEY, login: process.env.MICROSOFT_LOGIN_URL, graph: process.env.MICROSOFT_GRAPH_URL };
const kept: StoredFile[] = [];

type Added = { name: string; type: string; inline: boolean; cid?: string; data: Buffer; pieces: number };
type Draft = { mime: Buffer; files: Added[]; open: Map<string, Added & { size: number }> };
let server: Server;
let drafts = new Map<string, Draft>();
let plain: Buffer[] = [];
let sentDrafts: Draft[] = [];
let removed: string[] = [];
let broken: string[] = [];
/** Answers in place of the real one: by "METHOD last-part-of-the-path". */
let refuse: Record<string, { status: number; code?: string; cut?: boolean }> = {};

const bodyOf = (req: IncomingMessage) =>
  new Promise<Buffer>((resolve) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts)));
  });

async function standIn(req: IncomingMessage, res: ServerResponse) {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  const body = await bodyOf(req);
  const json = (status: number, value?: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(value === undefined ? undefined : JSON.stringify(value));
  };
  if (path.endsWith("/oauth2/v2.0/token")) return json(200, { access_token: "e30.e30.sig", expires_in: 3600 });
  const planned = refuse[`${req.method} ${path.split("/").pop()}`];
  if (planned?.cut) return void res.destroy();
  if (planned) return json(planned.status, { error: { code: planned.code ?? "ErrorPlanned", message: `planned ${planned.status}` } });
  if (body.length > LIMIT) return json(413, { error: { message: "request too large" } });

  const upload = path.match(/^\/upload\/(D\d+)\/(.+)$/);
  if (upload) {
    if (req.headers.authorization) broken.push("a token went with an upload");
    const draft = drafts.get(upload[1])!;
    const file = draft.open.get(upload[2])!;
    const range = String(req.headers["content-range"]).match(/^bytes (\d+)-(\d+)\/(\d+)$/)!.slice(1).map(Number);
    if (range[0] !== file.data.length || range[1] - range[0] + 1 !== body.length || range[2] !== file.size) broken.push(`wrong range ${req.headers["content-range"]}`);
    file.data = Buffer.concat([file.data, body]);
    file.pieces++;
    if (file.data.length < file.size) return json(200, { nextExpectedRanges: [String(file.data.length)] });
    draft.files.push(file);
    res.writeHead(201);
    return res.end();
  }
  if (req.headers.authorization !== "Bearer e30.e30.sig") return json(401, { error: { code: "InvalidAuthenticationToken" } });
  const user = `/v1.0/users/${MAILBOX}`;
  if (path === `${user}/sendMail`) {
    // Mail other tests left in the queue goes out here too: only ours is counted.
    const mime = Buffer.from(body.toString(), "base64");
    if (mime.includes(P)) plain.push(mime);
    return json(202);
  }
  if (path === `${user}/messages` && req.method === "POST") {
    if (req.headers["content-type"] !== "text/plain") broken.push("a draft that is not MIME");
    const id = `D${drafts.size + 1}`;
    drafts.set(id, { mime: Buffer.from(body.toString(), "base64"), files: [], open: new Map() });
    return json(201, { id });
  }
  const one = path.match(/\/messages\/(D\d+)(\/.*)?$/);
  const draft = one ? drafts.get(one[1]) : undefined;
  if (!one || !draft) return json(404, { error: { message: `no stand-in for ${req.method} ${path}` } });
  if (!one[2] && req.method === "DELETE") {
    removed.push(one[1]);
    return json(204);
  }
  if (one[2] === "/attachments") {
    const a = JSON.parse(body.toString()) as { name: string; contentType: string; isInline?: boolean; contentId?: string; contentBytes: string };
    draft.files.push({ name: a.name, type: a.contentType, inline: a.isInline === true, cid: a.contentId, data: Buffer.from(a.contentBytes, "base64"), pieces: 0 });
    return json(201, {});
  }
  if (one[2] === "/attachments/createUploadSession") {
    const a = (JSON.parse(body.toString()) as { AttachmentItem: { name: string; contentType: string; size: number; isInline?: boolean; contentId?: string } }).AttachmentItem;
    if (a.size < 3 * 1024 * 1024) return json(400, { error: { code: "ErrorAttachmentSizeShouldNotBeLessThanMinimumSize", message: "too small" } });
    draft.open.set(a.name, { name: a.name, type: a.contentType, inline: a.isInline === true, cid: a.contentId, data: Buffer.alloc(0), pieces: 0, size: a.size });
    return json(201, { uploadUrl: `${base}/upload/${one[1]}/${encodeURIComponent(a.name)}?authtoken=hush-hush` });
  }
  if (one[2] === "/send") {
    if (body.length) broken.push("a send with a body");
    sentDrafts.push(draft);
    return json(202);
  }
  json(404, { error: { message: `no stand-in for ${req.method} ${path}` } });
}

/** A stored file whose bytes tell its pieces apart. */
async function file(name: string, size: number, type = "application/pdf") {
  const data = Buffer.alloc(size);
  for (let i = 0; i < size; i += 4096) data.writeUInt32LE(i, Math.min(i, size - 4));
  // The store tidies names; here one goes out as written, so that its letters and signs are tried too.
  const stored = { ...(await saveBuffer(name, type, data)), fileName: name };
  kept.push(stored);
  return { stored, data };
}

async function send(subject: string, attachments: OutgoingEmail["attachments"], more: Partial<OutgoingEmail> = {}) {
  const row = await enqueueEmail({ to: [`customer${MARK}`], subject: `${P}${subject}`, text: "Here it is.", html: renderEmailHtml("Reply", ["Here it is."]), attachments, ...more });
  await deliverQueuedEmails(5000);
  return row!.id;
}
const rowOf = (id: string) => db.emailMessage.findUniqueOrThrow({ where: { id } });

async function cleanup() {
  await db.emailMessage.deleteMany({ where: { subject: { startsWith: P } } });
  await db.systemLog.deleteMany({ where: { message: { contains: P } } });
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  server = createServer((req, res) => void standIn(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.MICROSOFT_LOGIN_URL = base;
  process.env.MICROSOFT_GRAPH_URL = base;
  process.env.SETTINGS_SECRET_KEY = Buffer.alloc(32, 5).toString("base64");
  await cleanup();
  saved = await getSetting("mailServers");
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P453 Admin", userType: "TECHNICIAN" } })).id;
  forgetGraphTokens();
  await saveOutgoingServer({ kind: "graph", tenant: "contoso.onmicrosoft.com", clientId: "11111111-2222-3333-4444-555555555555", secret: "s", mailbox: MAILBOX }, adminId);
});

beforeEach(() => {
  drafts = new Map();
  plain = [];
  sentDrafts = [];
  removed = [];
  broken = [];
  refuse = {};
});

afterAll(async () => {
  await saveSetting("mailServers", saved);
  process.env.SETTINGS_SECRET_KEY = envBefore.key;
  process.env.MICROSOFT_LOGIN_URL = envBefore.login;
  process.env.MICROSOFT_GRAPH_URL = envBefore.graph;
  forgetGraphTokens();
  server.close();
  await removeFiles(kept);
  await cleanup();
  await db.$disconnect();
});

describe("a mail too large for one request", () => {
  it("goes with a file of 2.7 MB, as the one that failed on the live desk", async () => {
    const f = await file("Report.pdf", 2_734_489);
    const id = await send("2.7", [f.stored], { bcc: [`hidden${MARK}`], inReplyTo: "<before@x.test>", references: "<request.abc@x.test> <before@x.test>", autoReply: true });
    const row = await rowOf(id);
    expect([row.status, row.attempts, row.lastError]).toEqual(["SENT", 1, null]);
    expect([plain.length, sentDrafts.length, removed.length, broken]).toEqual([0, 1, 0, []]);
    expect(sentDrafts[0].files).toMatchObject([{ name: "Report.pdf", type: "application/pdf", inline: false, pieces: 0 }]);
    expect(sentDrafts[0].files[0].data.equals(f.data)).toBe(true);
    // Everything else of the mail is in the draft: who gets it, and what keeps its thread.
    const mime = await simpleParser(sentDrafts[0].mime, { keepCidLinks: true });
    expect(mime.messageId).toBe(row.messageId);
    expect(mime.inReplyTo).toBe("<before@x.test>");
    expect(mime.references).toEqual(["<request.abc@x.test>", "<before@x.test>"]);
    expect(sentDrafts[0].mime.toString()).toMatch(new RegExp(`^Bcc: hidden${MARK.replace(/\./g, "\\.")}`, "m"));
    expect(sentDrafts[0].mime.toString()).toMatch(/^Auto-Submitted: auto-replied/im);
    expect(mime.text).toContain("Here it is.");
    expect(mime.html).toContain("Here it is.");
    expect(mime.attachments).toEqual([]);
  });

  it("goes with a file of 3 MB, whichever way Microsoft counts them", async () => {
    const f = await file("three.pdf", 3_050_000);
    expect((await rowOf(await send("3.05", [f.stored]))).status).toBe("SENT");
    expect(sentDrafts[0].files[0].data.equals(f.data)).toBe(true);
  });

  it("goes with larger files in pieces, beside a small one and a picture in the words", async () => {
    const big = await file("Übersicht 2026.zip", 10_000_000, "application/zip");
    const small = await file("notes.txt", 500, "text/plain");
    const shot = await file("screen.png", 40_000, "image/png");
    const html = renderEmailHtml("Reply", [{ html: '<p>See <img src="cid:picture.abc" alt=""></p>' }]);
    const id = await send("pieces", [big.stored, small.stored, { ...shot.stored, cid: "picture.abc" }], { html });
    expect((await rowOf(id)).status).toBe("SENT");
    expect(broken).toEqual([]);
    expect(sentDrafts[0].files).toMatchObject([
      { name: "Übersicht 2026.zip", type: "application/zip", pieces: 4 },
      { name: "notes.txt", inline: false },
      { name: "screen.png", type: "image/png", inline: true, cid: "picture.abc" },
    ]);
    expect(sentDrafts[0].files[0].data.equals(big.data)).toBe(true);
    expect((await simpleParser(sentDrafts[0].mime, { keepCidLinks: true })).html).toContain("cid:picture.abc");
  });

  it("stays one plain request while it fits", async () => {
    const f = await file("small.pdf", 1_500_000);
    expect((await rowOf(await send("fits", [f.stored]))).status).toBe("SENT");
    expect([plain.length, drafts.size]).toEqual([1, 0]);
    expect((await simpleParser(plain[0])).attachments.map((a) => a.filename)).toEqual(["small.pdf"]);
  });
});

describe("when the large files cannot go", () => {
  it.each([
    ["no permission for a draft", { "POST messages": { status: 403 } }, 0],
    ["the file refused", { "POST attachments": { status: 413 } }, 1],
    ["the whole mail refused as too large", { "POST send": { status: 400, code: "ErrorMessageSizeExceeded" } }, 1],
  ])("sends the words at once and names the file: %s", async (what, plan, drafted) => {
    refuse = plan;
    const f = await file("Big <1> & only.pdf", 2_734_489);
    const small = await file("terms.pdf", 100_000);
    const id = await send(what, [f.stored, small.stored]);
    const row = await rowOf(id);
    expect([row.status, row.attempts]).toEqual(["SENT", 1]);
    expect(row.lastError).toContain("Sent without files Microsoft 365 did not take: Big <1> & only.pdf");
    expect([plain.length, sentDrafts.length, removed.length]).toEqual([1, 0, drafted]);
    const mail = await simpleParser(plain[0]);
    expect(mail.messageId).toBe(row.messageId);
    expect(mail.text).toContain("Not attached (too large for email): Big <1> & only.pdf.");
    expect(mail.html).toContain("Not attached (too large for email): Big &lt;1&gt; &amp; only.pdf.");
    expect(mail.attachments.map((a) => a.filename)).toEqual(["terms.pdf"]);
    expect(await db.systemLog.count({ where: { message: { contains: `${P}${what}` }, type: "ERROR" } })).toBe(1);
  });

  it("still sends the small file beside a picture that is too large itself", async () => {
    refuse = { "POST messages": { status: 403 } };
    const shot = await file("wall.png", 2_734_489, "image/png");
    const small = await file("terms.pdf", 100_000);
    const html = renderEmailHtml("Reply", [{ html: '<p>See <img src="cid:picture.abc" alt=""></p>' }]);
    expect((await rowOf(await send("picture", [{ ...shot.stored, cid: "picture.abc" }, small.stored], { html }))).status).toBe("SENT");
    const mail = await simpleParser(plain[0], { keepCidLinks: true });
    expect(mail.attachments.map((a) => a.filename)).toEqual(["terms.pdf"]);
    expect(mail.html).toContain("See [picture]");
    expect(mail.html).toContain("Not attached (too large for email): wall.png.");
  });

  it("sends long words alone when they leave the small files no room", async () => {
    refuse = { "POST messages": { status: 403 } };
    const big = await file("big.pdf", 2_734_489);
    const next = await file("next.pdf", 2_000_000);
    const row = await rowOf(await send("long words", [big.stored, next.stored], { text: "word ".repeat(100_000) }));
    expect([row.status, row.attempts, plain.length]).toEqual(["SENT", 1, 1]);
    const mail = await simpleParser(plain[0]);
    expect(mail.attachments).toEqual([]);
    expect(mail.text).toContain("Not attached (too large for email): big.pdf, next.pdf.");
  });

  it("tries again after a fault on Microsoft's side, and sends the words at the last try", async () => {
    refuse = { "POST attachments": { status: 503 } };
    const f = await file("later.pdf", 2_734_489);
    const id = await send("busy", [f.stored]);
    expect(await rowOf(id)).toMatchObject({ status: "QUEUED", attempts: 1 });
    expect([plain.length, sentDrafts.length, removed.length]).toEqual([0, 0, 1]);
    const again = (attempts: number) => db.emailMessage.update({ where: { id }, data: { attempts, sendAfter: new Date(0) } });
    await again(4);
    await deliverQueuedEmails(5000);
    expect(await rowOf(id)).toMatchObject({ status: "SENT", attempts: 5 });
    expect((await simpleParser(plain[0])).text).toContain("Not attached (too large for email): later.pdf.");
  });

  it("goes whole at the next try once the fault is over", async () => {
    refuse = { "POST attachments": { status: 503 } };
    const f = await file("whole.pdf", 2_734_489);
    const id = await send("over", [f.stored]);
    refuse = {};
    await db.emailMessage.update({ where: { id }, data: { sendAfter: new Date(0) } });
    await deliverQueuedEmails(5000);
    expect(await rowOf(id)).toMatchObject({ status: "SENT", attempts: 2, lastError: null });
    expect([plain.length, sentDrafts.length]).toEqual([0, 1]);
  });

  it("never sends the short form when it is not known whether the whole mail went", async () => {
    refuse = { "POST send": { status: 0, cut: true } };
    const f = await file("unsure.pdf", 2_734_489);
    const id = await send("unsure", [f.stored]);
    expect(await rowOf(id)).toMatchObject({ status: "QUEUED", attempts: 1 });
    expect([plain.length, removed.length]).toEqual([0, 0]);
    await db.emailMessage.update({ where: { id }, data: { attempts: 4, sendAfter: new Date(0) } });
    await deliverQueuedEmails(5000);
    expect((await rowOf(id)).status).toBe("FAILED");
    expect(plain.length).toBe(0);
  });

  it("keeps the upload's address, which holds a token, out of what is shown", async () => {
    const f = await file("secret.zip", 5_000_000, "application/zip");
    refuse = { "PUT secret.zip": { status: 500 } };
    const row = await rowOf(await send("secret", [f.stored]));
    expect(row.status).toBe("QUEUED");
    expect(row.lastError).toContain('refused the upload of "secret.zip" (HTTP 500)');
    expect(row.lastError).not.toMatch(/hush|upload\/|http:/);
  });
});

describe("a file over what any mail carries", () => {
  it("is named in the formatted half of the mail too", async () => {
    const huge = { storageKey: "none/huge", fileName: "disk image.iso", mimeType: "application/octet-stream", size: MAX_MAIL_ATTACHMENT_BYTES + 1 };
    const row = await enqueueEmail({ to: [`customer${MARK}`], subject: `${P}huge`, text: "Hi", html: renderEmailHtml("Reply", ["Hi"]), attachments: [huge] });
    expect(row!.textBody).toContain("Not attached (too large for email): disk image.iso.");
    expect(row!.htmlBody).toContain("Not attached (too large for email): disk image.iso.");
    await db.emailMessage.delete({ where: { id: row!.id } });
  });
});
