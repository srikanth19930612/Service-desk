// Setup > Mail server settings and Mail addresses: the outgoing and incoming servers (SMTP and
// IMAP, or Microsoft 365, saved here; else the server configuration's SMTP_* and IMAP_*), the name
// replies are sent with, the Reply-To address, the extra support addresses and how incoming mail
// is taken in.
import { mailHostError } from "@/lib/net/address-guard";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { canSealSecrets, openSecret, sealSecret, SecretKeyError } from "@/lib/secret-box";
import { getSetting, saveSetting, SETTINGS, type SettingValue } from "@/lib/settings";
import { envIncoming, envOutgoing, imapOptions, incomingConfig, mailIdentity, mailSecurityError, outgoingConfig, smtpOptions, type MailSecurity } from "./config";
import { forgetGraphToken, forgetGraphTokens, graphFolderStatus, graphToken, tokenRoles, type GraphConnection } from "./graph";

export class MailServerError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** The desk's own address: the one outgoing mail is sent from (the saved server's, else SMTP_FROM's). */
export async function supportAddress() {
  return (await mailIdentity()).address;
}

type ServerView = { kind: "smtp" | "imap"; source: "setup" | "env"; host: string; port: number; security: MailSecurity; user: string | null; passwordSaved: boolean };
/** Microsoft 365: never the secret, only that one is saved. */
type GraphView = { kind: "graph"; source: "setup"; tenant: string; clientId: string; mailbox: string; secretSaved: true };
export type OutgoingView = (ServerView & { kind: "smtp"; address: string }) | GraphView;
export type IncomingView = (ServerView & { kind: "imap"; mailbox: string }) | (GraphView & { folder: string });

/** The servers in use and what is saved, for the page: never a password or secret, sealed or not. */
export async function mailServerInfo() {
  const [saved, identity] = await Promise.all([getSetting("mailServers"), mailIdentity()]);
  const envOut = envOutgoing();
  const envIn = envIncoming();
  const so = saved.outgoing;
  const si = saved.incoming;
  const graph = (g: { tenant: string; clientId: string; mailbox: string }): GraphView => ({ kind: "graph", source: "setup", tenant: g.tenant, clientId: g.clientId, mailbox: g.mailbox, secretSaved: true });
  const outgoing: OutgoingView | null = so
    ? so.kind === "graph"
      ? graph(so)
      : { kind: "smtp", source: "setup", host: so.host, port: so.port, security: so.security, user: so.user || null, passwordSaved: Boolean(so.password), address: so.address }
    : envOut
      ? { kind: "smtp", source: "env", host: envOut.host, port: envOut.port, security: envOut.security, user: envOut.user, passwordSaved: Boolean(envOut.password), address: envOut.address }
      : null;
  const incoming: IncomingView | null = si
    ? si.kind === "graph"
      ? { ...graph(si), folder: si.folder }
      : { kind: "imap", source: "setup", host: si.host, port: si.port, security: si.security, user: si.user, passwordSaved: Boolean(si.password), mailbox: si.mailbox }
    : envIn
      ? { kind: "imap", source: "env", host: envIn.host, port: envIn.port, security: envIn.security, user: envIn.user, passwordSaved: Boolean(envIn.password), mailbox: envIn.mailbox }
      : null;
  return {
    outgoing,
    incoming,
    supportAddress: identity.address,
    senderName: identity.from.match(/^\s*"?([^"<]*?)"?\s*</)?.[1]?.trim() || null,
    canKeepPasswords: canSealSecrets(),
  };
}

/** The support address first, then the ones added in Setup. */
export function mailAddresses(mail: SettingValue<"mail">, support: string) {
  return [...new Set([support, ...mail.addresses.map((a) => a.toLowerCase())])];
}

/** Addresses that are the desk's own (the servers in use, Setup's addresses): mail from them is never a new request, nor copied on one. */
export async function ownAddresses() {
  const [mail, identity] = await Promise.all([getSetting("mail"), mailIdentity()]);
  return [...mailAddresses(mail, identity.address), identity.incomingUser ?? "", mail.replyTo ?? ""].map((a) => a.trim().toLowerCase()).filter((a) => a.includes("@"));
}

const ServerForm = z.object({
  replyBackName: SETTINGS.mail.shape.replyBackName,
  replyTo: z.preprocess((v) => (v === "" || v === undefined ? null : String(v).trim().toLowerCase()), z.email("Choose one of the mail addresses.").nullable()),
  acceptUnknownSenders: z.boolean(),
  disableEmailRequests: z.boolean(),
  // Phase 161: forms saved before keep the safe default.
  senderCheck: SETTINGS.mail.shape.senderCheck,
  trustedAuthServer: SETTINGS.mail.shape.trustedAuthServer,
  // Phase 338: one address or @domain per line (commas and spaces also separate them).
  automatedSenders: z.preprocess(
    (v) => (Array.isArray(v) ? v : [...new Set(String(v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))]),
    SETTINGS.mail.shape.automatedSenders,
  ),
});
export type MailServerInput = z.input<typeof ServerForm>;

/**
 * Saves the mail server settings. The two incoming options belong to the request settings, so
 * only those two fields of them change; "disable new requests" is the reverse of createFromEmail.
 */
export async function saveMailServer(input: MailServerInput, actorId: string) {
  const parsed = ServerForm.safeParse(input);
  if (!parsed.success) throw new MailServerError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const { replyBackName, replyTo, acceptUnknownSenders, disableEmailRequests, senderCheck, trustedAuthServer, automatedSenders } = parsed.data;
  const mail = await getSetting("mail");
  if (replyTo && !mailAddresses(mail, await supportAddress()).includes(replyTo)) throw new MailServerError("Choose one of the mail addresses.", { replyTo: ["Choose one of the mail addresses."] });
  await db.$transaction(async (tx) => {
    await saveSetting("mail", { ...mail, replyBackName, replyTo, senderCheck, trustedAuthServer, automatedSenders }, tx);
    const requests = await getSetting("requests", tx);
    await saveSetting("requests", { ...requests, acceptUnknownSenders, createFromEmail: !disableEmailRequests }, tx);
  });
  await audit({ actorId, action: "update", entityType: "Setting.mail", changes: { replyBackName, replyTo, acceptUnknownSenders, createFromEmail: !disableEmailRequests, senderCheck, trustedAuthServer, automatedSenders } });
}

/** Adds a support address; mail sent to it must reach the support mailbox (an alias or a forward). */
export async function addMailAddress(raw: string, actorId: string) {
  const address = raw.trim().toLowerCase();
  if (!z.email().safeParse(address).success) throw new MailServerError("Enter an email address.", { address: ["Enter an email address."] });
  const mail = await getSetting("mail");
  if (mailAddresses(mail, await supportAddress()).includes(address)) throw new MailServerError("That address is already listed.", { address: ["That address is already listed."] });
  if (mail.addresses.length >= 20) throw new MailServerError("At most 20 addresses can be added.");
  await saveSetting("mail", { ...mail, addresses: [...mail.addresses, address] });
  await audit({ actorId, action: "create", entityType: "Setting.mail", changes: { address } });
}

/** Removes an added address; the Reply-To address has to be changed first. */
export async function removeMailAddress(address: string, actorId: string) {
  const mail = await getSetting("mail");
  if (mail.replyTo === address) throw new MailServerError("Replies are sent to this address. Choose another Reply-To address first.");
  await saveSetting("mail", { ...mail, addresses: mail.addresses.filter((a) => a !== address) });
  await audit({ actorId, action: "delete", entityType: "Setting.mail", changes: { address } });
}

// ---- The servers themselves -------------------------------------------------------------

const Host = z
  .string()
  .trim()
  .min(1, "Enter the server name or IP address.")
  .max(253)
  .regex(/^[A-Za-z0-9.:\-\[\]]+$/, "Enter a server name or IP address, without spaces or a scheme.");
const Port = z.coerce.number({ error: "Enter a port from 1 to 65535." }).int("Enter a port from 1 to 65535.").min(1, "Enter a port from 1 to 65535.").max(65535, "Enter a port from 1 to 65535.");
const Security = z.enum(["none", "starttls", "ssl"], { error: "Choose how the connection is protected." });
const Password = z.string().max(500, "At most 500 characters.");
const Mailbox = z.string().trim().toLowerCase().pipe(z.email("Enter the mailbox's email address."));

const SmtpForm = z.object({
  kind: z.literal("smtp"),
  host: Host,
  port: Port,
  security: Security,
  user: z.string().trim().max(254),
  password: Password,
  address: z.string().trim().toLowerCase().pipe(z.email("Enter the address mail is sent from.")),
});
const ImapForm = z.object({
  kind: z.literal("imap"),
  host: Host,
  port: Port,
  security: Security,
  user: z.string().trim().min(1, "Enter the user name the mailbox signs in with.").max(254),
  password: Password,
  mailbox: z.string().trim().min(1, "Enter the folder to read, such as INBOX.").max(100),
});
/** Microsoft 365: an app registered in Microsoft Entra, signing in with its client secret. */
const GraphFields = {
  kind: z.literal("graph"),
  tenant: z
    .string()
    .trim()
    .min(1, "Enter the directory (tenant) ID or the tenant's domain.")
    .max(100)
    .regex(/^[A-Za-z0-9.-]+$/, "Enter the directory (tenant) ID or the tenant's domain, such as contoso.onmicrosoft.com."),
  clientId: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/, "Enter the application (client) ID, as Entra shows it."),
  secret: Password,
  mailbox: Mailbox,
};
const GraphOutForm = z.object(GraphFields);
const GraphInForm = z.object({ ...GraphFields, folder: z.string().trim().min(1, "Enter the folder to read, such as Inbox.").max(100) });

const OutgoingForm = z.discriminatedUnion("kind", [SmtpForm, GraphOutForm], { error: "Choose the server type." });
const IncomingForm = z.discriminatedUnion("kind", [ImapForm, GraphInForm], { error: "Choose the server type." });
export type OutgoingServerInput = z.input<typeof OutgoingForm>;
export type IncomingServerInput = z.input<typeof IncomingForm>;
export type MailSide = "outgoing" | "incoming";

const fieldError = (field: string, message: string) => new MailServerError(message, { [field]: [message] });

/**
 * The password to use with these values. A typed one is used as it is. Left blank, the saved one
 * is kept only for the same server, port, security and user name, so a saved password is never
 * sent to a server someone has just typed in, nor over a connection made less safe; otherwise it
 * has to be entered again.
 */
function passwordFor(
  typed: string,
  saved: { host: string; port: number; security: string; user: string; password: string } | null,
  values: { host: string; port: number; security: string; user: string },
) {
  if (typed) return { plain: typed, sealed: null as string | null };
  const same =
    saved && saved.password && saved.host.toLowerCase() === values.host.toLowerCase() && saved.port === values.port && saved.security === values.security && saved.user === values.user;
  if (!same) throw fieldError("password", saved?.password ? "Enter the password again: the server, port, security or user name changed." : "Enter the password.");
  return opened(saved.password, "password");
}

/**
 * The client secret to use. Left blank, the saved one is kept only for the same tenant, app and
 * mailbox, so it only ever goes to the app it was made for; a password of an SMTP or IMAP server
 * is never taken as a secret, nor the other way round.
 */
function secretFor(typed: string, saved: { tenant: string; clientId: string; mailbox: string; secret: string } | null, values: { tenant: string; clientId: string; mailbox: string }) {
  if (typed) return { plain: typed, sealed: null as string | null };
  const same = saved && saved.tenant.toLowerCase() === values.tenant.toLowerCase() && saved.clientId.toLowerCase() === values.clientId.toLowerCase() && saved.mailbox === values.mailbox;
  if (!same) throw fieldError("secret", saved ? "Enter the client secret again: the tenant, application or mailbox changed." : "Enter the client secret.");
  return opened(saved.secret, "secret");
}

function opened(sealed: string, field: string) {
  try {
    return { plain: openSecret(sealed), sealed };
  } catch (err) {
    throw fieldError(field, err instanceof Error ? err.message : "Enter it again.");
  }
}

function parsed<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new MailServerError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

type Resolved<V> = { v: V; plain: string | null; sealed: string | null };

async function outgoingValues(input: OutgoingServerInput): Promise<Resolved<z.infer<typeof OutgoingForm>>> {
  const v = parsed(OutgoingForm, input);
  const saved = (await getSetting("mailServers")).outgoing;
  if (v.kind === "graph") return { v, ...secretFor(v.secret, saved?.kind === "graph" ? saved : null, v) };
  await checkMailHost(v.host);
  checkMailSecurity(v.security, Boolean(v.user));
  if (!v.user) return { v, plain: null, sealed: "" };
  return { v, ...passwordFor(v.password, saved?.kind === "smtp" ? saved : null, v) };
}

async function incomingValues(input: IncomingServerInput): Promise<Resolved<z.infer<typeof IncomingForm>>> {
  const v = parsed(IncomingForm, input);
  const saved = (await getSetting("mailServers")).incoming;
  if (v.kind === "graph") return { v, ...secretFor(v.secret, saved?.kind === "graph" ? saved : null, v) };
  await checkMailHost(v.host);
  checkMailSecurity(v.security, true);
  return { v, ...passwordFor(v.password, saved?.kind === "imap" ? saved : null, v) };
}

/** Phase 165 (SEC-16): no test or save of a server on this machine or a link-local address, in production. */
async function checkMailHost(host: string) {
  const error = await mailHostError(host);
  if (error) throw fieldError("host", error);
}

/** Phase 415: in production, no sign-in over a connection that is not encrypted, on a test or a save. */
function checkMailSecurity(security: string, signsIn: boolean) {
  const error = mailSecurityError(security, signsIn);
  if (error) throw fieldError("security", error);
}

const seal = (plain: string, field: string) => {
  try {
    return sealSecret(plain);
  } catch (err) {
    throw fieldError(field, err instanceof SecretKeyError ? err.message : "It could not be kept.");
  }
};

const failure = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function trySmtp(c: Parameters<typeof smtpOptions>[0]) {
  const transport = nodemailer.createTransport(smtpOptions(c));
  try {
    await transport.verify();
    return null;
  } catch (err) {
    return failure(err);
  } finally {
    transport.close();
  }
}

async function tryImap(c: Parameters<typeof imapOptions>[0] & { mailbox: string }) {
  let client: ImapFlow | null = null;
  try {
    client = new ImapFlow(imapOptions(c));
    // A refused connection is reported by connect(); keep a late socket error from going unhandled.
    client.on("error", () => undefined);
    await client.connect();
    const status = await client.status(c.mailbox, { unseen: true });
    if (!status) throw new Error(`folder "${c.mailbox}" not found`);
    await client.logout();
    return { error: null, unseen: status.unseen ?? 0 };
  } catch (err) {
    client?.close();
    return { error: failure(err), unseen: 0 };
  }
}

/**
 * Microsoft 365, sending: signs the app in. Whether it may send as the mailbox is only known
 * when it sends; the permission is named when Entra put it in the token (it is not there when
 * it is granted in Exchange, with RBAC for Applications). A test always signs in afresh: a token
 * kept from before may lack rights given since, or outlive its secret (Phase 454).
 */
async function tryGraphSend(c: GraphConnection) {
  forgetGraphToken(c);
  try {
    const roles = tokenRoles(await graphToken(c));
    const note = roles.includes("Mail.Send") ? " The app holds Mail.Send." : " Mail.Send is not in its token: grant it in Entra, or in Exchange with RBAC for Applications; it is checked when the first mail is sent.";
    return { ok: true, message: `Outgoing: Microsoft 365 signed the app in for ${c.mailbox}.${note}` };
  } catch (err) {
    return { ok: false, message: `Outgoing: failed (${failure(err)}).` };
  }
}

/** Microsoft 365, reading: signs the app in, afresh as well, and opens the folder, reading nothing. */
async function tryGraphRead(c: GraphConnection, folder: string) {
  forgetGraphToken(c);
  try {
    const f = await graphFolderStatus(c, folder);
    return { ok: true, message: `Incoming: signed in to Microsoft 365; ${f.unread} unread in ${f.name} of ${c.mailbox}.` };
  } catch (err) {
    return { ok: false, message: `Incoming: failed (${failure(err)}).` };
  }
}

const graphOf = (v: { tenant: string; clientId: string; mailbox: string }, secret: string): GraphConnection => ({ cloud: "global", tenant: v.tenant, clientId: v.clientId, secret, mailbox: v.mailbox });

/** Signs in to the outgoing server as typed (not saved), sending nothing. */
export async function testOutgoingServer(input: OutgoingServerInput) {
  const { v, plain } = await outgoingValues(input);
  if (v.kind === "graph") return tryGraphSend(graphOf(v, plain!));
  const error = await trySmtp({ host: v.host, port: v.port, security: v.security, user: v.user || null, password: plain });
  return error ? { ok: false, message: `Outgoing: failed (${error}).` } : { ok: true, message: `Outgoing: signed in to ${v.host}:${v.port}.` };
}

/** Signs in to the incoming server as typed (not saved) and opens the folder, reading nothing. */
export async function testIncomingServer(input: IncomingServerInput) {
  const { v, plain } = await incomingValues(input);
  if (v.kind === "graph") return tryGraphRead(graphOf(v, plain!), v.folder);
  const r = await tryImap({ host: v.host, port: v.port, security: v.security, user: v.user, password: plain!, mailbox: v.mailbox });
  return r.error ? { ok: false, message: `Incoming: failed (${r.error}).` } : { ok: true, message: `Incoming: signed in to ${v.host}:${v.port}; ${r.unseen} unread in ${v.mailbox}.` };
}

/** What changed, for the audit log: never a password or secret, only whether it changed. */
const changed = (typed: string, none = false) => (none ? "none" : typed ? "changed" : "kept");

/** Saves the outgoing server; from then on it is used instead of the server configuration's. */
export async function saveOutgoingServer(input: OutgoingServerInput, actorId: string) {
  const { v, plain, sealed } = await outgoingValues(input);
  const all = await getSetting("mailServers");
  if (v.kind === "graph") {
    const secret = sealed ?? seal(plain!, "secret");
    await saveSetting("mailServers", { ...all, outgoing: { kind: "graph", cloud: "global", tenant: v.tenant, clientId: v.clientId, secret, mailbox: v.mailbox } });
    await audit({ actorId, action: "update", entityType: "Setting.mailServers", changes: { side: "outgoing", kind: "Microsoft 365", tenant: v.tenant, clientId: v.clientId, mailbox: v.mailbox, secret: changed(v.secret) } });
  } else {
    const password = v.user ? (sealed ?? seal(plain!, "password")) : "";
    await saveSetting("mailServers", { ...all, outgoing: { kind: "smtp", host: v.host, port: v.port, security: v.security, user: v.user, password, address: v.address } });
    await audit({ actorId, action: "update", entityType: "Setting.mailServers", changes: { side: "outgoing", kind: "SMTP", host: v.host, port: v.port, security: v.security, user: v.user || null, address: v.address, password: changed(v.password, !v.user) } });
  }
  forgetGraphTokens();
}

/** Saves the incoming server; from then on it is read instead of the server configuration's. */
export async function saveIncomingServer(input: IncomingServerInput, actorId: string) {
  const { v, plain, sealed } = await incomingValues(input);
  const all = await getSetting("mailServers");
  if (v.kind === "graph") {
    const secret = sealed ?? seal(plain!, "secret");
    await saveSetting("mailServers", { ...all, incoming: { kind: "graph", cloud: "global", tenant: v.tenant, clientId: v.clientId, secret, mailbox: v.mailbox, folder: v.folder } });
    await audit({ actorId, action: "update", entityType: "Setting.mailServers", changes: { side: "incoming", kind: "Microsoft 365", tenant: v.tenant, clientId: v.clientId, mailbox: v.mailbox, folder: v.folder, secret: changed(v.secret) } });
  } else {
    const password = sealed ?? seal(plain!, "password");
    await saveSetting("mailServers", { ...all, incoming: { kind: "imap", host: v.host, port: v.port, security: v.security, user: v.user, password, mailbox: v.mailbox } });
    await audit({ actorId, action: "update", entityType: "Setting.mailServers", changes: { side: "incoming", kind: "IMAP", host: v.host, port: v.port, security: v.security, user: v.user, mailbox: v.mailbox, password: changed(v.password) } });
  }
  forgetGraphTokens();
}

/** Forgets a saved server (and its password or secret): the server configuration's is used again. */
export async function clearMailServer(side: MailSide, actorId: string) {
  const all = await getSetting("mailServers");
  if (!all[side]) return;
  await saveSetting("mailServers", { ...all, [side]: null });
  forgetGraphTokens();
  await audit({ actorId, action: "delete", entityType: "Setting.mailServers", changes: { side } });
}

/** Signs in to the outgoing and incoming servers, sending nothing; one line for each. */
export async function checkMailServers(): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  try {
    const out = await outgoingConfig();
    if (!out) lines.push("Outgoing: not configured; mail is written to the log instead of being sent.");
    else if (out.kind === "graph") {
      const r = await tryGraphSend(out.graph);
      if (!r.ok) ok = false;
      lines.push(r.message);
    } else {
      const error = await trySmtp(out);
      if (error) ok = false;
      lines.push(error ? `Outgoing: failed (${error}).` : `Outgoing: signed in to ${out.host}.`);
    }
  } catch (err) {
    ok = false;
    lines.push(`Outgoing: ${failure(err)}`);
  }
  try {
    const inc = await incomingConfig();
    if (!inc) lines.push("Incoming: not configured; requests are not created from email.");
    else if (inc.kind === "graph") {
      const r = await tryGraphRead(inc.graph, inc.folder);
      if (!r.ok) ok = false;
      lines.push(r.message);
    } else {
      const r = await tryImap(inc);
      if (r.error) ok = false;
      lines.push(r.error ? `Incoming: failed (${r.error}).` : `Incoming: signed in to ${inc.host}; ${r.unseen} unread in ${inc.mailbox}.`);
    }
  } catch (err) {
    ok = false;
    lines.push(`Incoming: ${failure(err)}`);
  }
  return { ok, lines };
}
