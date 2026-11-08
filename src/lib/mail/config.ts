// The mail servers in use: those saved in Setup > Mail server settings, else the server
// configuration's (SMTP_* and IMAP_*). Sending, fetching, the loop checks and Test connection
// all read them from here, so a save takes effect without a restart.
import type { ImapFlowOptions } from "imapflow";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { openSecret } from "@/lib/secret-box";
import { getSetting } from "@/lib/settings";

/** How the connection is protected; "auto" is the server configuration's own behaviour. */
export type MailSecurity = "none" | "starttls" | "ssl" | "auto";
export const SECURITY_LABELS: Record<Exclude<MailSecurity, "auto">, string> = { none: "None", starttls: "STARTTLS", ssl: "SSL/TLS" };

export type OutgoingConfig = { source: "setup" | "env"; host: string; port: number; security: MailSecurity; user: string | null; password: string | null; from: string; address: string };
export type IncomingConfig = { source: "setup" | "env"; host: string; port: number; security: MailSecurity; user: string; password: string; mailbox: string };

const ENV_FROM_DEFAULT = "Service Desk <servicedesk@localhost>";
const addressIn = (header: string) => (header.match(/<([^>]+)>/)?.[1] ?? header).trim().toLowerCase();

export function envOutgoing(env: Record<string, string | undefined> = process.env): OutgoingConfig | null {
  if (!env.SMTP_HOST) return null;
  const from = env.SMTP_FROM || ENV_FROM_DEFAULT;
  return { source: "env", host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), security: "auto", user: env.SMTP_USER || null, password: env.SMTP_USER ? (env.SMTP_PASSWORD ?? "") : null, from, address: addressIn(from) };
}

export function envIncoming(env: Record<string, string | undefined> = process.env): IncomingConfig | null {
  if (!env.IMAP_HOST || !env.IMAP_USER) return null;
  return {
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
  return {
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
  return { source: "setup", host: saved.host, port: saved.port, security: saved.security, user: saved.user, password: saved.password ? openSecret(saved.password) : "", mailbox: saved.mailbox };
}

/** The desk's sending address and incoming sign-in, without opening any password (for the loop checks and the pages). */
export async function mailIdentity(): Promise<{ address: string; from: string; incomingUser: string | null }> {
  const saved = await getSetting("mailServers");
  const from = saved.outgoing?.address ?? envFrom();
  return { address: addressIn(from), from, incomingUser: (saved.incoming?.user ?? envIncoming()?.user ?? null)?.toLowerCase() ?? null };
}

/** Seconds a Test connection or a send waits before giving up on a server that does not answer. */
const TIMEOUT_MS = 15_000;

/** nodemailer's options for an outgoing server: "none" never upgrades, STARTTLS must upgrade, SSL/TLS starts encrypted. */
export function smtpOptions(c: Pick<OutgoingConfig, "host" | "port" | "security" | "user" | "password">): SMTPTransport.Options {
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
  };
}

/** imapflow's options for an incoming server. */
export function imapOptions(c: Pick<IncomingConfig, "host" | "port" | "security" | "user" | "password">): ImapFlowOptions {
  const security = c.security === "ssl" ? { secure: true } : c.security === "starttls" ? { secure: false, doSTARTTLS: true } : c.security === "none" ? { secure: false, doSTARTTLS: false } : { secure: false };
  return { host: c.host, port: c.port, ...security, auth: { user: c.user, pass: c.password }, logger: false, connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS };
}
