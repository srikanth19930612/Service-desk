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
  type MailSide,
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
  const common = { host: text(formData, "host"), port: text(formData, "port"), security: text(formData, "security") as "ssl", user: text(formData, "user"), password: text(formData, "password") };
  try {
    if (op === "clear") {
      await clearMailServer(side, admin.id);
      revalidatePath("/admin/mail-server");
      return { ok: true, message: "The server configuration's server is used again." };
    }
    if (op === "test") {
      const r = side === "outgoing" ? await testOutgoingServer({ ...common, address: text(formData, "address") }) : await testIncomingServer({ ...common, mailbox: text(formData, "mailbox") });
      return r.ok ? { ok: true, message: `${r.message} Nothing was saved.` } : { error: r.message };
    }
    if (side === "outgoing") await saveOutgoingServer({ ...common, address: text(formData, "address") }, admin.id);
    else await saveIncomingServer({ ...common, mailbox: text(formData, "mailbox") }, admin.id);
  } catch (err) {
    if (err instanceof MailServerError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/mail-server");
  revalidatePath("/admin/mail-addresses");
  return { ok: true, message: side === "outgoing" ? "Outgoing server saved; mail is sent through it from now on." : "Incoming server saved; new mail is read from it from now on." };
}

export async function outgoingServerAction(_: FormState, formData: FormData) {
  return serverAction("outgoing", formData);
}

export async function incomingServerAction(_: FormState, formData: FormData) {
  return serverAction("incoming", formData);
}
