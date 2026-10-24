import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { mailAddresses, mailServerInfo } from "@/lib/mail/server";
import { getSetting } from "@/lib/settings";
import { checkMailServersAction, saveMailServerAction } from "./actions";

export default async function MailServerPage() {
  await requireAdmin("admin.helpdesk");
  const [mail, requests] = await Promise.all([getSetting("mail"), getSetting("requests")]);
  const info = mailServerInfo();
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Mail server settings"
        description="The servers come from the server configuration; here you set the name replies go out with, where they are answered, and how incoming mail is taken in."
        actions={
          <Link href="/admin/mail-addresses" className="text-sm text-indigo-700 hover:underline">
            Mail addresses
          </Link>
        }
      />
      <dl className="grid gap-3 rounded border border-sd-border bg-white p-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs uppercase tracking-wide text-slate-500">Support address</dt>
          <dd className="break-all">{info.supportAddress}</dd>
          <dd className="text-xs text-slate-500">Mail is sent from this address (SMTP_FROM).</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-slate-500">Outgoing (SMTP)</dt>
          {info.outgoing ? (
            <>
              <dd className="break-all">
                {info.outgoing.host}:{info.outgoing.port}
              </dd>
              {info.outgoing.user ? <dd className="break-all text-xs text-slate-500">Signs in as {info.outgoing.user}</dd> : null}
            </>
          ) : (
            <dd className="text-slate-500">Not configured: mail is written to the log instead of being sent.</dd>
          )}
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-slate-500">Incoming (IMAP)</dt>
          {info.incoming ? (
            <>
              <dd className="break-all">
                {info.incoming.host}:{info.incoming.port}, {info.incoming.mailbox}
              </dd>
              <dd className="break-all text-xs text-slate-500">Signs in as {info.incoming.user}</dd>
            </>
          ) : (
            <dd className="text-slate-500">Not configured: requests are not created from email.</dd>
          )}
        </div>
        <p className="text-xs text-slate-500 sm:col-span-3">Servers and passwords are changed in the server configuration (SMTP_* and IMAP_*), never here.</p>
      </dl>
      <ActionForm action={checkMailServersAction} submitLabel="Test connection">
        <p className="text-sm text-slate-600">Signs in to both servers and reports back. No mail is sent or read.</p>
      </ActionForm>
      <ActionForm action={saveMailServerAction}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reply back name" name="replyBackName" hint={`The sender name on the mail the desk sends. Empty: ${info.senderName ? `"${info.senderName}"` : "the address alone"}.`}>
            <Input name="replyBackName" defaultValue={mail.replyBackName} maxLength={80} />
            <FieldError name="replyBackName" />
          </Field>
          <Field label="Reply-To address" name="replyTo" hint="Replies to the desk's mail are sent here.">
            <Select name="replyTo" defaultValue={mail.replyTo ?? ""} placeholder="The support address" options={mailAddresses(mail).map((a) => ({ value: a, label: a }))} />
            <FieldError name="replyTo" />
          </Field>
        </div>
        <fieldset className="space-y-2 rounded-md border border-slate-200 p-3">
          <legend className="px-1 text-sm font-medium text-slate-700">Incoming settings</legend>
          <Checkbox name="acceptUnknownSenders" label="Accept emails from unknown users" defaultChecked={requests.acceptUnknownSenders} />
          <Checkbox name="disableEmailRequests" label="Disable new request creation through email" defaultChecked={!requests.createFromEmail} />
          <p className="text-xs text-slate-500">Replies to existing requests are always added to them. Unknown senders get a requester account without sign-in.</p>
        </fieldset>
      </ActionForm>
    </div>
  );
}
