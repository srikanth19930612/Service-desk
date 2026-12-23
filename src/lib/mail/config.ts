// The mail servers in use: those saved in Setup > Mail server settings (SMTP and IMAP, or
// Microsoft 365), else the server configuration's (SMTP_* and IMAP_*). Sending, fetching, the
// loop checks and Test connection all read them from here, so a save takes effect at once.
import type { ImapFlowOptions } from "imapflow";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { openSecret } from "@/lib/secret-box";
import { getSetting } from "@/lib/settings";
import { mailLiteralError, mailLookup } from "@/lib/net/address-guard";
import { guardedSocket, mailGuarded } from "./connect";
import type { GraphConnection } from "./graph";

/** How the connection is protected; "auto" is the server configuration's own behaviour. */
export type MailSecurity = "none" | "starttls" | "ssl" | "auto";
export const SECURITY_LABELS: Record<Exclude<MailSecurity, "auto">, string> = { none: "None", starttls: "STARTTLS", ssl: "SSL/TLS" };

export type SmtpConfig = { kind: "smtp"; source: "setup" | "env"; host: string; port: number; security: MailSecurity; user: string | null; password: string | null; from: string; address: string };
export type ImapConfig = { kind: "imap"; source: "setup" | "env"; host: string; port: number; security: MailSecurity; user: string; password: string; mailbox: string };
/** Microsoft 365: sent from, or read from, the mailbox through Microsoft Graph. */
export type GraphOutgoingConfig = { kind: "graph"; source: "setup"; graph: GraphConnection; from: string; address: string };
export type GraphIncomingConfig = { kind: "graph"; source: "setup"; graph: GraphConnection; folder: string; user: string };
export type OutgoingConfig = SmtpConfig | GraphOutgoingConfig;
export type IncomingConfig = ImapConfig | GraphIncomingConfig;

const ENV_FROM_DEFAULT = "Service Desk <servicedesk@localhost>";
const addressIn = (header: string) => (header.match(/<([^>]+)>/)?.[1] ?? header).trim().toLowerCase();

export function envOutgoing(env: Record<string, string | undefined> = process.env): SmtpConfig | null {
  if (!env.SMTP_HOST) return null;
  const from = env.SMTP_FROM || ENV_FROM_DEFAULT;
  return { kind: "smtp", source: "env", host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), security: "auto", user: env.SMTP_USER || null, password: env.SMTP_USER ? (env.SMTP_PASSWORD ?? "") : null, from, address: addressIn(from) };
}

export function envIncoming(env: Record<string, string | undefined> = process.env): ImapConfig | null {
  if (!env.IMAP_HOST || !env.IMAP_USER) return null;
  return {
    kind: "imap",
    source: "env",
    host: env.IMAP_HOST,
    port: Number(env.IMAP_PORT || 993),
    security: (env.IMAP_SECURE ?? "true") !== "false" ? "ssl" : "auto",
    user: env.IMAP_USER,
    password: env.IMAP_PASSWORD ?? "",
    mailbox: env.IMAP_MAILBOX || "INBOX",
  };
}

/** The sender header when the server configuration's servers are used, or no server at all. */
export const envFrom = (env: Record<string, string | undefined> = process.env) => env.SMTP_FROM || ENV_FROM_DEFAULT;

/**
 * The outgoing server in use, with its password opened; null when none is set anywhere (mail
 * is then written to the log). Throws when a saved password cannot be opened.
 */
export async function outgoingConfig(): Promise<OutgoingConfig | null> {
  const saved = (await getSetting("mailServers")).outgoing;
  if (!saved) return envOutgoing();
  if (saved.kind === "graph") {
    const graph = { cloud: saved.cloud, tenant: saved.tenant, clientId: saved.clientId, secret: openSecret(saved.secret), mailbox: saved.mailbox };
    return { kind: "graph", source: "setup", graph, from: saved.mailbox, address: saved.mailbox.toLowerCase() };
  }
  return {
    kind: "smtp",
    source: "setup",
    host: saved.host,
    port: saved.port,
    security: saved.security,
    user: saved.user || null,
    password: saved.user ? (saved.password ? openSecret(saved.password) : "") : null,
    from: saved.address,
    address: saved.address.toLowerCase(),
  };
}

/** The incoming server in use, with its password opened; null when none is set anywhere. Throws when a saved password cannot be opened. */
export async function incomingConfig(): Promise<IncomingConfig | null> {
  const saved = (await getSetting("mailServers")).incoming;
  if (!saved) return envIncoming();
  if (saved.kind === "graph") {
    const graph = { cloud: saved.cloud, tenant: saved.tenant, clientId: saved.clientId, secret: openSecret(saved.secret), mailbox: saved.mailbox };
    return { kind: "graph", source: "setup", graph, folder: saved.folder, user: saved.mailbox.toLowerCase() };
  }
  return { kind: "imap", source: "setup", host: saved.host, port: saved.port, security: saved.security, user: saved.user, password: saved.password ? openSecret(saved.password) : "", mailbox: saved.mailbox };
}

/** The desk's sending address and incoming sign-in, without opening any password (for the loop checks and the pages). */
export async function mailIdentity(): Promise<{ address: string; from: string; incomingUser: string | null }> {
  const saved = await getSetting("mailServers");
  const out = saved.outgoing;
  const from = out ? (out.kind === "graph" ? out.mailbox : out.address) : envFrom();
  const inc = saved.incoming;
  const incomingUser = inc ? (inc.kind === "graph" ? inc.mailbox : inc.user) : (envIncoming()?.user ?? null);
  return { address: addressIn(from), from, incomingUser: incomingUser?.toLowerCase() ?? null };
}

/** Seconds a Test connection or a send waits before giving up on a server that does not answer. */
const TIMEOUT_MS = 15_000;

export const PLAIN_MAIL_MESSAGE = "With no protection the user name and password cross the network in clear text. Choose STARTTLS or SSL/TLS.";

/**
 * Phase 415: why a mail server set in Setup may not be used with this protection, or null. In
 * production nobody signs in over a connection that is not encrypted. A relay that asks for no
 * sign-in may stay plain, and development keeps "None" for a local test server. Pure.
 */
export function mailSecurityError(security: string, signsIn: boolean, env: Record<string, string | undefined> = process.env): string | null {
  return env.NODE_ENV === "production" && security === "none" && signsIn ? PLAIN_MAIL_MESSAGE : null;
}

/** nodemailer's options for an outgoing server: "none" never upgrades, STARTTLS must upgrade, SSL/TLS starts encrypted. */
export function smtpOptions(c: Pick<SmtpConfig, "host" | "port" | "security" | "user" | "password"> & { source?: SmtpConfig["source"] }): SMTPTransport.Options {
  const security =
    c.security === "ssl" ? { secure: true } : c.security === "starttls" ? { secure: false, requireTLS: true } : c.security === "none" ? { secure: false, ignoreTLS: true } : { secure: c.port === 465 };
  return {
    host: c.host,
    port: c.port,
    ...security,
    auth: c.user ? { user: c.user, pass: c.password ?? "" } : undefined,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: 60_000,
    // SEC-36: connected here, to an address checked at that moment.
    ...(mailGuarded(c) ? { getSocket: guardedSocket({ host: c.host, port: c.port, timeoutMs: TIMEOUT_MS }) } : {}),
  };
}

/** imapflow's options for an incoming server. Throws for an address a mail server may not have. */
export function imapOptions(c: Pick<ImapConfig, "host" | "port" | "security" | "user" | "password"> & { source?: ImapConfig["source"] }): ImapFlowOptions {
  const security = c.security === "ssl" ? { secure: true } : c.security === "starttls" ? { secure: false, doSTARTTLS: true } : c.security === "none" ? { secure: false, doSTARTTLS: false } : { secure: false };
  // SEC-36: imapflow hands these on to the connection, encrypted or not, so the name is looked up
  // by the check and nowhere else. An address is not looked up at all: it is checked here.
  const guarded = mailGuarded(c);
  const refused = guarded ? mailLiteralError(c.host) : null;
  if (refused) throw new Error(refused);
  const tls = guarded ? ({ lookup: mailLookup() } as ImapFlowOptions["tls"]) : undefined;
  return { host: c.host, port: c.port, ...security, ...(tls ? { tls } : {}), auth: { user: c.user, pass: c.password }, logger: false, connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS };
}
