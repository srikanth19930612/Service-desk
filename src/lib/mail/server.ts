// Setup > Mail server settings and Mail addresses: the outgoing and incoming servers (saved here,
// else the server configuration's SMTP_* and IMAP_*), the name replies are sent with, the
// Reply-To address, the extra support addresses and how incoming mail is taken in.
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { canSealSecrets, openSecret, sealSecret, SecretKeyError } from "@/lib/secret-box";
import { getSetting, saveSetting, SETTINGS, type SettingValue } from "@/lib/settings";
import { envIncoming, envOutgoing, imapOptions, incomingConfig, mailIdentity, outgoingConfig, smtpOptions, type MailSecurity } from "./config";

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

type ServerView = { source: "setup" | "env"; host: string; port: number; security: MailSecurity; user: string | null; passwordSaved: boolean };

/** The servers in use and what is saved, for the page: never a password, sealed or not. */
export async function mailServerInfo() {
  const [saved, identity] = await Promise.all([getSetting("mailServers"), mailIdentity()]);
  const envOut = envOutgoing();
  const envIn = envIncoming();
  const outgoing: (ServerView & { address: string }) | null = saved.outgoing
    ? { source: "setup", host: saved.outgoing.host, port: saved.outgoing.port, security: saved.outgoing.security, user: saved.outgoing.user || null, passwordSaved: Boolean(saved.outgoing.password), address: saved.outgoing.address }
    : envOut
      ? { source: "env", host: envOut.host, port: envOut.port, security: envOut.security, user: envOut.user, passwordSaved: Boolean(envOut.password), address: envOut.address }
      : null;
  const incoming: (ServerView & { mailbox: string }) | null = saved.incoming
    ? { source: "setup", host: saved.incoming.host, port: saved.incoming.port, security: saved.incoming.security, user: saved.incoming.user, passwordSaved: Boolean(saved.incoming.password), mailbox: saved.incoming.mailbox }
    : envIn
      ? { source: "env", host: envIn.host, port: envIn.port, security: envIn.security, user: envIn.user, passwordSaved: Boolean(envIn.password), mailbox: envIn.mailbox }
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
});
export type MailServerInput = z.input<typeof ServerForm>;

/**
 * Saves the mail server settings. The two incoming options belong to the request settings, so
 * only those two fields of them change; "disable new requests" is the reverse of createFromEmail.
 */
export async function saveMailServer(input: MailServerInput, actorId: string) {
  const parsed = ServerForm.safeParse(input);
  if (!parsed.success) throw new MailServerError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const { replyBackName, replyTo, acceptUnknownSenders, disableEmailRequests } = parsed.data;
  const mail = await getSetting("mail");
  if (replyTo && !mailAddresses(mail, await supportAddress()).includes(replyTo)) throw new MailServerError("Choose one of the mail addresses.", { replyTo: ["Choose one of the mail addresses."] });
  await db.$transaction(async (tx) => {
    await saveSetting("mail", { ...mail, replyBackName, replyTo }, tx);
    const requests = await getSetting("requests", tx);
    await saveSetting("requests", { ...requests, acceptUnknownSenders, createFromEmail: !disableEmailRequests }, tx);
  });
  await audit({ actorId, action: "update", entityType: "Setting.mail", changes: { replyBackName, replyTo, acceptUnknownSenders, createFromEmail: !disableEmailRequests } });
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

const OutgoingForm = z.object({
  host: Host,
  port: Port,
  security: Security,
  user: z.string().trim().max(254),
  password: Password,
  address: z.string().trim().toLowerCase().pipe(z.email("Enter the address mail is sent from.")),
});
const IncomingForm = z.object({
  host: Host,
  port: Port,
  security: Security,
  user: z.string().trim().min(1, "Enter the user name the mailbox signs in with.").max(254),
  password: Password,
  mailbox: z.string().trim().min(1, "Enter the folder to read, such as INBOX.").max(100),
});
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
  try {
    return { plain: openSecret(saved.password), sealed: saved.password };
  } catch (err) {
    throw fieldError("password", err instanceof Error ? err.message : "Enter the password again.");
  }
}

function parsed<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new MailServerError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

async function outgoingValues(input: OutgoingServerInput) {
  const v = parsed(OutgoingForm, input);
  const saved = (await getSetting("mailServers")).outgoing;
  const pw = v.user ? passwordFor(v.password, saved, v) : { plain: null, sealed: "" };
  return { v, pw };
}

async function incomingValues(input: IncomingServerInput) {
  const v = parsed(IncomingForm, input);
  const saved = (await getSetting("mailServers")).incoming;
  return { v, pw: passwordFor(v.password, saved, v) };
}

const seal = (plain: string) => {
  try {
    return sealSecret(plain);
  } catch (err) {
    throw fieldError("password", err instanceof SecretKeyError ? err.message : "The password could not be kept.");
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
  const client = new ImapFlow(imapOptions(c));
  // A refused connection is reported by connect(); keep a late socket error from going unhandled.
  client.on("error", () => undefined);
  try {
    await client.connect();
    const status = await client.status(c.mailbox, { unseen: true });
    if (!status) throw new Error(`folder "${c.mailbox}" not found`);
    await client.logout();
    return { error: null, unseen: status.unseen ?? 0 };
  } catch (err) {
    client.close();
    return { error: failure(err), unseen: 0 };
  }
}

/** Signs in to the outgoing server as typed (not saved), sending nothing. */
export async function testOutgoingServer(input: OutgoingServerInput) {
  const { v, pw } = await outgoingValues(input);
  const error = await trySmtp({ host: v.host, port: v.port, security: v.security, user: v.user || null, password: pw.plain });
  return error ? { ok: false, message: `Outgoing: failed (${error}).` } : { ok: true, message: `Outgoing: signed in to ${v.host}:${v.port}.` };
}

/** Signs in to the incoming server as typed (not saved) and opens the folder, reading nothing. */
export async function testIncomingServer(input: IncomingServerInput) {
  const { v, pw } = await incomingValues(input);
  const r = await tryImap({ host: v.host, port: v.port, security: v.security, user: v.user, password: pw.plain, mailbox: v.mailbox });
  return r.error ? { ok: false, message: `Incoming: failed (${r.error}).` } : { ok: true, message: `Incoming: signed in to ${v.host}:${v.port}; ${r.unseen} unread in ${v.mailbox}.` };
}

/** Saves the outgoing server; from then on it is used instead of the server configuration's. */
export async function saveOutgoingServer(input: OutgoingServerInput, actorId: string) {
  const { v, pw } = await outgoingValues(input);
  const password = v.user ? (pw.sealed ?? seal(pw.plain!)) : "";
  const all = await getSetting("mailServers");
  await saveSetting("mailServers", { ...all, outgoing: { host: v.host, port: v.port, security: v.security, user: v.user, password, address: v.address } });
  await audit({ actorId, action: "update", entityType: "Setting.mailServers", changes: { side: "outgoing", host: v.host, port: v.port, security: v.security, user: v.user || null, address: v.address, password: !v.user ? "none" : v.password ? "changed" : "kept" } });
}

/** Saves the incoming server; from then on it is read instead of the server configuration's. */
export async function saveIncomingServer(input: IncomingServerInput, actorId: string) {
  const { v, pw } = await incomingValues(input);
  const password = pw.sealed ?? seal(pw.plain);
  const all = await getSetting("mailServers");
  await saveSetting("mailServers", { ...all, incoming: { host: v.host, port: v.port, security: v.security, user: v.user, password, mailbox: v.mailbox } });
  await audit({ actorId, action: "update", entityType: "Setting.mailServers", changes: { side: "incoming", host: v.host, port: v.port, security: v.security, user: v.user, mailbox: v.mailbox, password: v.password ? "changed" : "kept" } });
}

/** Forgets a saved server (and its password): the server configuration's is used again. */
export async function clearMailServer(side: MailSide, actorId: string) {
  const all = await getSetting("mailServers");
  if (!all[side]) return;
  await saveSetting("mailServers", { ...all, [side]: null });
  await audit({ actorId, action: "delete", entityType: "Setting.mailServers", changes: { side } });
}

/** Signs in to the outgoing and incoming servers, sending nothing; one line for each. */
export async function checkMailServers(): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  try {
    const out = await outgoingConfig();
    if (!out) lines.push("Outgoing: not configured; mail is written to the log instead of being sent.");
    else {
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
    else {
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
