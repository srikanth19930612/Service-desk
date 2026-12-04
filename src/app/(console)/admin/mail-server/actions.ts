"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import {
  checkMailServers,
  clearMailServer,
  MailServerError,
  saveIncomingServer,
  saveMailServer,
  saveOutgoingServer,
  testIncomingServer,
  testOutgoingServer,
  type IncomingServerInput,
  type MailSide,
  type OutgoingServerInput,
} from "@/lib/mail/server";

export async function saveMailServerAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  try {
    await saveMailServer(
      {
        replyBackName: String(formData.get("replyBackName") ?? ""),
        replyTo: String(formData.get("replyTo") ?? ""),
        acceptUnknownSenders: formData.get("acceptUnknownSenders") === "on",
        disableEmailRequests: formData.get("disableEmailRequests") === "on",
        senderCheck: String(formData.get("senderCheck") ?? "failed") as "failed",
        trustedAuthServer: String(formData.get("trustedAuthServer") ?? ""),
        automatedSenders: String(formData.get("automatedSenders") ?? ""),
      },
      admin.id,
    );
  } catch (err) {
    if (err instanceof MailServerError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/mail-server");
  revalidatePath("/admin/request-settings");
  return { ok: true, message: "Mail server settings saved." };
}

export async function checkMailServersAction(): Promise<FormState> {
  await requireAdmin("admin.helpdesk");
  const { ok, lines } = await checkMailServers();
  return ok ? { ok: true, message: lines.join(" ") } : { error: lines.join(" ") };
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "");

/**
 * One server's form: Test connection signs in with what was typed (nothing is saved), Save keeps
 * it, and "Use the server configuration" forgets it.
 */
async function serverAction(side: MailSide, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const op = text(formData, "op");
  // Microsoft 365, or the plain servers (SMTP to send, IMAP to read), as the form's server type says.
  const graph = text(formData, "kind") === "graph";
  const plain = { host: text(formData, "host"), port: text(formData, "port"), security: text(formData, "security") as "ssl", user: text(formData, "user"), password: text(formData, "password") };
  const m365 = { kind: "graph" as const, tenant: text(formData, "tenant"), clientId: text(formData, "clientId"), secret: text(formData, "secret"), mailbox: text(formData, "graphMailbox") };
  const outgoing: OutgoingServerInput = graph ? m365 : { kind: "smtp", ...plain, address: text(formData, "address") };
  const incoming: IncomingServerInput = graph ? { ...m365, folder: text(formData, "folder") } : { kind: "imap", ...plain, mailbox: text(formData, "mailbox") };
  try {
    if (op === "clear") {
      await clearMailServer(side, admin.id);
      revalidatePath("/admin/mail-server");
      return { ok: true, message: "The server configuration's server is used again." };
    }
    if (op === "test") {
      const r = side === "outgoing" ? await testOutgoingServer(outgoing) : await testIncomingServer(incoming);
      return r.ok ? { ok: true, message: `${r.message} Nothing was saved.` } : { error: r.message };
    }
    if (side === "outgoing") await saveOutgoingServer(outgoing, admin.id);
    else await saveIncomingServer(incoming, admin.id);
  } catch (err) {
    if (err instanceof MailServerError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/mail-server");
  revalidatePath("/admin/mail-addresses");
  return { ok: true, message: side === "outgoing" ? "Outgoing mail settings saved; mail is sent this way from now on." : "Incoming mail settings saved; new mail is read this way from now on." };
}

export async function outgoingServerAction(_: FormState, formData: FormData) {
  return serverAction("outgoing", formData);
}

export async function incomingServerAction(_: FormState, formData: FormData) {
  return serverAction("incoming", formData);
}
