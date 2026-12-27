// Microsoft 365 through Microsoft Graph, signed in as an app registered in Microsoft Entra
// (client credentials: tenant, client ID and secret; no person signs in). Mail is sent as MIME
// with users/{mailbox}/sendMail; one too large for that goes as a draft whose files are added one
// by one (Phase 453). Mail is read from a folder of the mailbox, as MIME too, so the same
// parsing and threading as IMAP apply. The secret only ever goes to Microsoft's sign-in address.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import type { Transport } from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";

export type GraphConnection = { tenant: string; clientId: string; secret: string; mailbox: string; cloud: "global" };

/** A failure that retrying does not mend (the mail is too large): the mail fails at once. */
export class PermanentMailError extends Error {
  permanent = true;
}

/**
 * Phase 453: a mail with large files that surely did not go out. `permanent` says that another try
 * would end the same way, so whoever sends it may send the mail without the files instead.
 */
export class LargeMailError extends Error {
  constructor(
    message: string,
    public permanent: boolean,
  ) {
    super(message);
  }
}

/** Microsoft said to slow down: leave the rest for the next run. */
export class GraphThrottledError extends Error {}

export class GraphError extends Error {
  constructor(
    message: string,
    public status?: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** Fixed addresses per cloud; the server configuration may point both elsewhere (tests and local stand-ins only). */
export function graphEndpoints(cloud: "global" = "global") {
  void cloud;
  return {
    login: (process.env.MICROSOFT_LOGIN_URL || "https://login.microsoftonline.com").replace(/\/$/, ""),
    graph: (process.env.MICROSOFT_GRAPH_URL || "https://graph.microsoft.com").replace(/\/$/, ""),
  };
}

const TIMEOUT_MS = 15_000;
/** Graph refuses requests over 4 MB; the MIME goes base64-encoded, so this is the encoded size. */
export const GRAPH_MAX_REQUEST_BYTES = 4 * 1024 * 1024;
/** Files one plain sendMail carries with room for the words: they are base64-encoded twice, so they grow by about 1.85. */
export const GRAPH_PLAIN_FILE_BYTES = 2 * 1024 * 1024;
/** A file under 3 MB is added to a draft in one request; Graph refuses an upload session for it. */
const SESSION_FROM_BYTES = 3_000_000;
/** One piece of an upload; Microsoft asks for less than 4 MB. */
const PIECE_BYTES = 3 * 1024 * 1024;
/** A request that carries a file, or sends a mail with large ones, takes longer than the others. */
const FILE_TIMEOUT_MS = 120_000;

/** A token younger than this, refused, is not worth a second try at once: so a poll that stays refused signs in once. */
const JUST_ISSUED_MS = 60_000;

const tokens = new Map<string, { token: string; issued: number; expires: number }>();
const fingerprint = (c: GraphConnection) => createHash("sha256").update([c.cloud, c.tenant, c.clientId, c.secret, graphEndpoints(c.cloud).login].join("\n")).digest("hex");

/** Forgets the tokens kept for these settings (a side was saved or cleared). */
export function forgetGraphTokens() {
  tokens.clear();
}

/**
 * Forgets the token kept for one app. A token carries the permissions granted when it was issued,
 * so after Graph refuses it (401/403) the next try asks Entra again: consent given since then
 * counts at once instead of after the old token expires, up to an hour later.
 */
export function forgetGraphToken(c: GraphConnection) {
  tokens.delete(fingerprint(c));
}

/** An app token for Graph; kept until a minute before it expires. Entra's own message (AADSTS...) is passed on. */
export async function graphToken(c: GraphConnection): Promise<string> {
  const key = fingerprint(c);
  const held = tokens.get(key);
  if (held && held.expires > Date.now() + 60_000) return held.token;
  const { login, graph } = graphEndpoints(c.cloud);
  let res: Response;
  try {
    res = await fetch(`${login}/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: c.clientId, client_secret: c.secret, scope: `${graph}/.default`, grant_type: "client_credentials" }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new GraphError(`Microsoft sign-in could not be reached (${err instanceof Error ? err.message : String(err)}).`);
  }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    const why = body.error_description?.split(/\r?\n/)[0] ?? body.error ?? `HTTP ${res.status}`;
    throw new GraphError(`Microsoft sign-in refused the app: ${why}`, res.status);
  }
  tokens.set(key, { token: body.access_token, issued: Date.now(), expires: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

/** The application permissions Entra put in the token (none when they are granted in Exchange instead). */
export function tokenRoles(token: string): string[] {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { roles?: unknown };
    return Array.isArray(payload.roles) ? payload.roles.filter((r): r is string => typeof r === "string") : [];
  } catch {
    return [];
  }
}

const user = (c: GraphConnection) => `/users/${encodeURIComponent(c.mailbox)}`;

/** One request with the token kept, or a new one; `older` when that token may predate rights given since. */
async function graphTry(c: GraphConnection, path: string, init: RequestInit, timeout: number) {
  const token = await graphToken(c);
  const older = Date.now() - (tokens.get(fingerprint(c))?.issued ?? 0) > JUST_ISSUED_MS;
  try {
    const res = await fetch(`${graphEndpoints(c.cloud).graph}/v1.0${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(timeout),
    });
    return { res, older };
  } catch (err) {
    throw new GraphError(`Microsoft Graph could not be reached (${err instanceof Error ? err.message : String(err)}).`);
  }
}

/**
 * Phase 454: a refused token is dropped, so the next request signs in again and rights given since
 * count at once, in every process that keeps tokens (a save in Setup clears only its own). When the
 * token was an older one, that is tried here, once; a refused request did nothing, so it is safe to
 * repeat, also when it sends a mail.
 */
async function graphFetch(c: GraphConnection, path: string, init: RequestInit = {}, timeout = TIMEOUT_MS): Promise<Response> {
  const refused = (res: Response) => {
    if (res.status !== 401 && res.status !== 403) return false;
    forgetGraphToken(c);
    return true;
  };
  const first = await graphTry(c, path, init, timeout);
  let res = first.res;
  if (refused(res) && first.older) {
    res = (await graphTry(c, path, init, timeout)).res;
    refused(res);
  }
  if (res.status === 429) throw new GraphThrottledError("Microsoft Graph asked to slow down; the rest waits for the next run.");
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    const why = body.error?.message ?? body.error?.code ?? `HTTP ${res.status}`;
    if (res.status === 413) throw new PermanentMailError(`Microsoft 365 refused the mail as too large (${why}).`);
    throw new GraphError(`Microsoft Graph refused the request: ${why}`, res.status, body.error?.code);
  }
  return res;
}

/** The size of a MIME message once encoded for Graph. */
const encodedBytes = (mime: Buffer) => Math.ceil(mime.length / 3) * 4;

/** One MIME message as a request body; a message over Graph's limit is refused before it is sent. */
function mimeRequest(mime: Buffer): RequestInit {
  if (encodedBytes(mime) > GRAPH_MAX_REQUEST_BYTES) {
    throw new PermanentMailError(`Too large for Microsoft 365: ${(encodedBytes(mime) / 1048576).toFixed(1)} MB once encoded, over Microsoft Graph's 4 MB per mail. Send the files another way, or use an SMTP server.`);
  }
  return { method: "POST", headers: { "content-type": "text/plain" }, body: mime.toString("base64") };
}

/** Sends one MIME message from the mailbox (it is kept in its Sent Items). */
export async function sendMime(c: GraphConnection, mime: Buffer) {
  await graphFetch(c, `${user(c)}/sendMail`, mimeRequest(mime));
}

type GraphFile = { name: string; type: string; cid?: string; data: () => Promise<Buffer> };

/** The files of a mail as nodemailer was given them: a path on disk, or the content itself. */
function graphFiles(attachments: SendMailOptions["attachments"]): GraphFile[] {
  return (attachments ?? []).map((a) => ({
    name: a.filename || "file",
    type: a.contentType || "application/octet-stream",
    ...(a.cid ? { cid: a.cid } : {}),
    data: async () => {
      if (typeof a.path === "string") return readFile(a.path);
      if (typeof a.content === "string" || Buffer.isBuffer(a.content)) return Buffer.from(a.content as string);
      throw new Error(`"${a.filename}" cannot be read.`);
    },
  }));
}

/** Adds one file to a draft: in one request, or in pieces when it is large. */
async function attachToDraft(c: GraphConnection, draft: string, file: GraphFile) {
  const data = await file.data();
  const inline = file.cid ? { isInline: true, contentId: file.cid } : {};
  const whole = () =>
    graphFetch(
      c,
      `${draft}/attachments`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ "@odata.type": "#microsoft.graph.fileAttachment", name: file.name, contentType: file.type, ...inline, contentBytes: data.toString("base64") }),
      },
      FILE_TIMEOUT_MS,
    );
  if (data.length < SESSION_FROM_BYTES) return void (await whole());
  let session: { uploadUrl?: string };
  try {
    const res = await graphFetch(c, `${draft}/attachments/createUploadSession`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ AttachmentItem: { attachmentType: "file", name: file.name, contentType: file.type, size: data.length, ...inline } }),
    });
    session = (await res.json()) as { uploadUrl?: string };
  } catch (err) {
    // Microsoft does not say whether its 3 MB is 3,000,000 bytes or 3,145,728: between the two, whichever way it takes.
    if (err instanceof GraphError && err.code === "ErrorAttachmentSizeShouldNotBeLessThanMinimumSize") return void (await whole());
    throw err;
  }
  if (!session.uploadUrl) throw new GraphError("Microsoft Graph gave no address to upload the file to.");
  // The address carries its own permission: no token goes with it, and it is never put in a message.
  for (let start = 0; start < data.length; start += PIECE_BYTES) {
    const piece = data.subarray(start, start + PIECE_BYTES);
    let res: Response;
    try {
      res = await fetch(session.uploadUrl, {
        method: "PUT",
        headers: { "content-type": "application/octet-stream", "content-range": `bytes ${start}-${start + piece.length - 1}/${data.length}` },
        body: new Uint8Array(piece),
        signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
      });
    } catch {
      throw new GraphError(`The upload of "${file.name}" to Microsoft 365 was cut off.`);
    }
    if (res.status === 429) throw new GraphThrottledError("Microsoft Graph asked to slow down; the mail waits for the next run.");
    if (!res.ok) throw new GraphError(`Microsoft 365 refused the upload of "${file.name}" (HTTP ${res.status}).`, res.status);
    const left = ((await res.json().catch(() => ({}))) as { nextExpectedRanges?: string[] }).nextExpectedRanges;
    if (start + piece.length >= data.length && left?.length) throw new GraphError(`Microsoft 365 did not take all of "${file.name}".`);
  }
}

/** Whether the same request would be refused again: a refusal, not a sign-in, a conflict or a busy server. */
const refusedForGood = (err: unknown) =>
  err instanceof PermanentMailError || (err instanceof GraphError && err.status !== undefined && err.status >= 400 && err.status < 500 && ![401, 408, 409, 412, 423].includes(err.status));

const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Phase 453: sends a mail too large for one request. The words go to the mailbox as a draft (MIME,
 * so Bcc and the threading headers stay), each file is added to it, and the draft is sent. While
 * it surely did not go out, the draft is removed and a LargeMailError thrown; when sending itself
 * was cut off, that is not known, and the plain error is passed on.
 */
async function sendInParts(c: GraphConnection, words: Buffer, files: GraphFile[]) {
  let draft = "";
  const giveUp = async (err: unknown) => {
    if (draft) await graphFetch(c, draft, { method: "DELETE" }).catch(() => undefined);
    return new LargeMailError(reasonOf(err), refusedForGood(err));
  };
  try {
    const made = (await (await graphFetch(c, `${user(c)}/messages`, mimeRequest(words), FILE_TIMEOUT_MS)).json()) as { id?: string };
    if (!made.id) throw new GraphError("Microsoft Graph gave the draft no ID.");
    draft = `${user(c)}/messages/${encodeURIComponent(made.id)}`;
    // One after the other: a draft takes one change at a time.
    for (const file of files) await attachToDraft(c, draft, file);
  } catch (err) {
    throw await giveUp(err);
  }
  try {
    await graphFetch(c, `${draft}/send`, { method: "POST" }, FILE_TIMEOUT_MS);
  } catch (err) {
    throw refusedForGood(err) || err instanceof GraphThrottledError ? await giveUp(err) : err;
  }
}

const buildMime = (node: { build(cb: (err: Error | null, mime: Buffer) => void): void }) =>
  new Promise<Buffer>((resolve, reject) => node.build((err, mime) => (err ? reject(err) : resolve(mime))));

/** A nodemailer transport that sends through Graph, so delivery works as with SMTP. Bcc stays in the MIME: Graph takes the recipients from it. */
export function graphTransport(c: GraphConnection): Transporter {
  const transport: Transport<{ envelope: { from: string | false; to: string[] }; messageId: string }> = {
    name: "microsoft-graph",
    version: "1",
    send(mail, callback) {
      const send = async () => {
        mail.message.keepBcc = true;
        const mime = await buildMime(mail.message);
        const files = graphFiles(mail.data.attachments);
        if (encodedBytes(mime) <= GRAPH_MAX_REQUEST_BYTES || !files.length) return sendMime(c, mime);
        const words = new MailComposer({ ...mail.data, attachments: [], messageId: mail.message.messageId() }).compile();
        words.keepBcc = true;
        return sendInParts(c, await buildMime(words), files);
      };
      send().then(
        () => callback(null, { envelope: mail.message.getEnvelope(), messageId: mail.message.messageId() }),
        (e: Error) => callback(e, undefined as never),
      );
    },
  };
  return nodemailer.createTransport(transport) as unknown as Transporter;
}

/** Well-known folder names Graph takes as they are. */
const WELL_KNOWN = new Set(["inbox", "archive", "junkemail", "deleteditems", "sentitems", "drafts"]);

/** The folder's Graph id: a well-known name, else a folder of that display name at the top or inside the Inbox. */
export async function folderId(c: GraphConnection, folder: string): Promise<string> {
  const name = folder.trim();
  if (WELL_KNOWN.has(name.toLowerCase().replace(/\s+/g, ""))) return name.toLowerCase().replace(/\s+/g, "");
  const filter = `?$filter=${encodeURIComponent(`displayName eq '${name.replace(/'/g, "''")}'`)}&$select=id`;
  for (const base of [`${user(c)}/mailFolders`, `${user(c)}/mailFolders/inbox/childFolders`]) {
    const found = (await (await graphFetch(c, `${base}${filter}`)).json()) as { value?: { id: string }[] };
    if (found.value?.[0]) return found.value[0].id;
  }
  throw new GraphError(`folder "${name}" not found in ${c.mailbox}`);
}

/** Signs in and opens the folder, reading nothing. */
export async function graphFolderStatus(c: GraphConnection, folder: string) {
  const id = await folderId(c, folder);
  const f = (await (await graphFetch(c, `${user(c)}/mailFolders/${encodeURIComponent(id)}?$select=displayName,unreadItemCount`)).json()) as { displayName?: string; unreadItemCount?: number };
  return { name: f.displayName ?? folder, unread: f.unreadItemCount ?? 0 };
}

/**
 * Unread mail in the folder, oldest first, as MIME. Each is handed to `store`, and marked read
 * only once it is stored, so nothing is lost when storing fails. A mail `store` answers "later"
 * for stays unread, and the next is taken.
 */
export async function fetchUnreadMime(c: GraphConnection, folder: string, max: number, store: (mime: Buffer, graphId: string) => Promise<boolean | "later">) {
  const id = await folderId(c, folder);
  const list = (await (
    await graphFetch(c, `${user(c)}/mailFolders/${encodeURIComponent(id)}/messages?$filter=${encodeURIComponent("isRead eq false")}&$select=id,receivedDateTime&$top=${max}`)
  ).json()) as { value?: { id: string; receivedDateTime?: string }[] };
  const messages = [...(list.value ?? [])].sort((a, b) => (a.receivedDateTime ?? "").localeCompare(b.receivedDateTime ?? ""));
  let stored = 0;
  for (const m of messages) {
    const mime = Buffer.from(await (await graphFetch(c, `${user(c)}/messages/${encodeURIComponent(m.id)}/$value`)).arrayBuffer());
    const took = await store(mime, m.id);
    if (took === "later") continue;
    if (took) stored++;
    await graphFetch(c, `${user(c)}/messages/${encodeURIComponent(m.id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ isRead: true }) });
  }
  return stored;
}
