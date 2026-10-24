// Setup > Mail server settings and Mail addresses. The servers and their passwords stay in the
// server configuration (SMTP_* and IMAP_*); what admins set here is the name replies are sent
// with, the Reply-To address, the extra support addresses and how incoming mail is taken in.
import { ImapFlow } from "imapflow";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting, saveSetting, SETTINGS, type SettingValue } from "@/lib/settings";
import { getTransport } from "./deliver";
import { imapConfigured } from "./inbound";
import { addressOf, defaultFrom } from "./outbox";

export class MailServerError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** The desk's own address: the one outgoing mail is sent from. */
export function supportAddress() {
  return addressOf(defaultFrom());
}

/** What the server configuration says, without any password. */
export function mailServerInfo() {
  const env = process.env;
  return {
    outgoing: env.SMTP_HOST ? { host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), user: env.SMTP_USER || null } : null,
    incoming: imapConfigured()
      ? { host: env.IMAP_HOST!, port: Number(env.IMAP_PORT || 993), user: env.IMAP_USER!, mailbox: env.IMAP_MAILBOX || "INBOX" }
      : null,
    supportAddress: supportAddress(),
    senderName: defaultFrom().match(/^\s*"?([^"<]*?)"?\s*</)?.[1]?.trim() || null,
  };
}

/** The support address first, then the ones added in Setup. */
export function mailAddresses(mail: SettingValue<"mail">) {
  return [...new Set([supportAddress(), ...mail.addresses.map((a) => a.toLowerCase())])];
}

/** Addresses that are the desk's own: mail from them is never a new request, nor copied on one. */
export async function ownAddresses() {
  const mail = await getSetting("mail");
  return [...mailAddresses(mail), process.env.IMAP_USER ?? "", mail.replyTo ?? ""].map((a) => a.trim().toLowerCase()).filter((a) => a.includes("@"));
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
  if (replyTo && !mailAddresses(mail).includes(replyTo)) throw new MailServerError("Choose one of the mail addresses.", { replyTo: ["Choose one of the mail addresses."] });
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
  if (mailAddresses(mail).includes(address)) throw new MailServerError("That address is already listed.", { address: ["That address is already listed."] });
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

/** Signs in to the outgoing and incoming servers, sending nothing; one line for each. */
export async function checkMailServers(): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  const transport = getTransport();
  if (!transport) lines.push("Outgoing: not configured; mail is written to the log instead of being sent.");
  else {
    try {
      await transport.verify();
      lines.push(`Outgoing: signed in to ${process.env.SMTP_HOST}.`);
    } catch (err) {
      ok = false;
      lines.push(`Outgoing: failed (${err instanceof Error ? err.message : String(err)}).`);
    }
  }
  if (!imapConfigured()) lines.push("Incoming: not configured; requests are not created from email.");
  else {
    const client = new ImapFlow({
      host: process.env.IMAP_HOST!,
      port: Number(process.env.IMAP_PORT || 993),
      secure: (process.env.IMAP_SECURE ?? "true") !== "false",
      auth: { user: process.env.IMAP_USER!, pass: process.env.IMAP_PASSWORD ?? "" },
      logger: false,
    });
    try {
      await client.connect();
      const mailbox = process.env.IMAP_MAILBOX || "INBOX";
      const status = await client.status(mailbox, { unseen: true });
      if (!status) throw new Error(`mailbox "${mailbox}" not found`);
      lines.push(`Incoming: signed in to ${process.env.IMAP_HOST}; ${status.unseen ?? 0} unread in ${mailbox}.`);
      await client.logout();
    } catch (err) {
      ok = false;
      lines.push(`Incoming: failed (${err instanceof Error ? err.message : String(err)}).`);
    }
  }
  return { ok, lines };
}
