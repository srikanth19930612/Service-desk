import { logOnlyRefused } from "@/lib/mail/deliver";
import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Badge, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { SECURITY_LABELS, type MailSecurity } from "@/lib/mail/config";
import { SENDER_CHECK_LABELS, SENDER_CHECKS } from "@/lib/mail/sender-auth";
import { mailAddresses, mailServerInfo } from "@/lib/mail/server";
import { getSetting } from "@/lib/settings";
import { checkMailServersAction, incomingServerAction, outgoingServerAction, saveMailServerAction } from "./actions";
import { MailServerForm } from "./server-form";

/** The form's security choice for a server: its own, or for the server configuration's the one its port suggests. */
const securityChoice = (s: MailSecurity, port: number) => (s !== "auto" ? s : port === 465 || port === 993 ? "ssl" : port === 587 ? "starttls" : "none");
const securityText = (s: MailSecurity) => (s === "auto" ? "as the server offers" : SECURITY_LABELS[s]);

function Source({ setup }: { setup: boolean }) {
  return setup ? <Badge color="#4f46e5">Saved here</Badge> : <Badge color="#64748b">Server configuration</Badge>;
}

export default async function MailServerPage() {
  await requireAdmin("admin.helpdesk");
  const [mail, requests, info] = await Promise.all([getSetting("mail"), getSetting("requests"), mailServerInfo()]);
  const out = info.outgoing;
  const inc = info.incoming;
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Mail server settings"
        description="The servers the desk sends and fetches its mail through, the name replies go out with, where they are answered, and how incoming mail is taken in."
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
          <dd className="text-xs text-slate-500">Mail is sent from this address.</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-slate-500">Outgoing</dt>
          {out ? (
            <>
              {out.kind === "graph" ? (
                <>
                  <dd>Microsoft 365</dd>
                  <dd className="break-all text-xs text-slate-500">Sends as {out.mailbox}</dd>
                </>
              ) : (
                <>
                  <dd className="break-all">
                    SMTP {out.host}:{out.port}
                  </dd>
                  <dd className="text-xs text-slate-500">
                    {securityText(out.security)}
                    {out.user ? `; signs in as ${out.user}` : "; no sign-in"}
                  </dd>
                </>
              )}
              <dd className="mt-1">
                <Source setup={out.source === "setup"} />
              </dd>
            </>
          ) : (
            logOnlyRefused() ? (
              <dd role="alert" className="text-amber-700">
                Not configured: mail waits in the queue, unsent, until an outgoing server is set below.
              </dd>
            ) : (
              <dd className="text-slate-500">Not configured: mail is written to the log instead of being sent.</dd>
            )
          )}
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-slate-500">Incoming</dt>
          {inc ? (
            <>
              {inc.kind === "graph" ? (
                <>
                  <dd>Microsoft 365</dd>
                  <dd className="break-all text-xs text-slate-500">
                    Reads {inc.folder} of {inc.mailbox}
                  </dd>
                </>
              ) : (
                <>
                  <dd className="break-all">
                    IMAP {inc.host}:{inc.port}, {inc.mailbox}
                  </dd>
                  <dd className="break-all text-xs text-slate-500">
                    {securityText(inc.security)}; signs in as {inc.user}
                  </dd>
                </>
              )}
              <dd className="mt-1">
                <Source setup={inc.source === "setup"} />
              </dd>
            </>
          ) : (
            <dd className="text-slate-500">Not configured: requests are not created from email.</dd>
          )}
        </div>
        <p className="text-xs text-slate-500 sm:col-span-3">Settings saved below (a server, or Microsoft 365) are used instead of the server configuration&apos;s (SMTP_* and IMAP_*), which stays as the fallback.</p>
      </dl>
      <ActionForm action={checkMailServersAction} submitLabel="Test connection">
        <p className="text-sm text-slate-600">Signs in to both servers in use and reports back. No mail is sent or read.</p>
      </ActionForm>

      {info.canKeepPasswords ? null : (
        <p role="note" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Passwords cannot be saved here until SETTINGS_SECRET_KEY (32 random bytes, as base64) is set in the server configuration. Servers can still be tested, and an
          outgoing server without sign-in can be saved.
        </p>
      )}

      <section aria-labelledby="outgoing-title" className="space-y-3 rounded border border-sd-border bg-white p-4">
        <h2 id="outgoing-title" className="font-semibold">
          Outgoing mail
        </h2>
        <MailServerForm
          key={`out-${JSON.stringify(out)}`}
          side="outgoing"
          action={outgoingServerAction}
          saved={out?.source === "setup"}
          secretSaved={out?.kind === "graph" ? true : Boolean(out?.passwordSaved)}
          canKeepPasswords={info.canKeepPasswords}
          defaults={
            out?.kind === "graph"
              ? { kind: "graph", host: "", port: "587", security: "starttls", user: "", address: info.supportAddress, tenant: out.tenant, clientId: out.clientId, graphMailbox: out.mailbox }
              : {
                  kind: "server",
                  host: out?.host ?? "",
                  port: String(out?.port ?? 587),
                  security: out ? securityChoice(out.security, out.port) : "starttls",
                  user: out?.user ?? "",
                  address: out?.address ?? info.supportAddress,
                  tenant: "",
                  clientId: "",
                  graphMailbox: info.supportAddress,
                }
          }
        />
      </section>

      <section aria-labelledby="incoming-title" className="space-y-3 rounded border border-sd-border bg-white p-4">
        <h2 id="incoming-title" className="font-semibold">
          Incoming mail
        </h2>
        <MailServerForm
          key={`in-${JSON.stringify(inc)}`}
          side="incoming"
          action={incomingServerAction}
          saved={inc?.source === "setup"}
          secretSaved={inc?.kind === "graph" ? true : Boolean(inc?.passwordSaved)}
          canKeepPasswords={info.canKeepPasswords}
          defaults={
            inc?.kind === "graph"
              ? { kind: "graph", host: "", port: "993", security: "ssl", user: "", mailbox: "INBOX", tenant: inc.tenant, clientId: inc.clientId, graphMailbox: inc.mailbox, folder: inc.folder }
              : {
                  kind: "server",
                  host: inc?.host ?? "",
                  port: String(inc?.port ?? 993),
                  security: inc ? securityChoice(inc.security, inc.port) : "ssl",
                  user: inc?.user ?? "",
                  mailbox: inc?.mailbox ?? "INBOX",
                  tenant: out?.kind === "graph" ? out.tenant : "",
                  clientId: "",
                  graphMailbox: out?.kind === "graph" ? out.mailbox : info.supportAddress,
                  folder: "Inbox",
                }
          }
        />
      </section>

      <ActionForm action={saveMailServerAction}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reply back name" name="replyBackName" hint={`The sender name on the mail the desk sends. Empty: ${info.senderName ? `"${info.senderName}"` : "the address alone"}.`}>
            <Input name="replyBackName" defaultValue={mail.replyBackName} maxLength={80} />
            <FieldError name="replyBackName" />
          </Field>
          <Field label="Reply-To address" name="replyTo" hint="Replies to the desk's mail are sent here.">
            <Select name="replyTo" defaultValue={mail.replyTo ?? ""} placeholder="The support address" options={mailAddresses(mail, info.supportAddress).map((a) => ({ value: a, label: a }))} />
            <FieldError name="replyTo" />
          </Field>
        </div>
        <fieldset className="space-y-2 rounded-md border border-slate-200 p-3">
          <legend className="px-1 text-sm font-medium text-slate-700">Incoming settings</legend>
          <Checkbox name="acceptUnknownSenders" label="Accept emails from unknown users" defaultChecked={requests.acceptUnknownSenders} />
          <Checkbox name="disableEmailRequests" label="Disable new request creation through email" defaultChecked={!requests.createFromEmail} />
          <p className="text-xs text-slate-500">Replies to existing requests are always added to them. Unknown senders get a requester account without sign-in.</p>
          {/* Phase 338: monitoring alerts and other wanted automatic mail. */}
          <Field
            label="Automatic senders that raise requests"
            name="automatedSenders"
            hint="Mail from no-reply addresses and automatic mail is normally skipped. List the senders whose mail should still become requests, such as a monitoring system's alerts: one address per line, or @domain for every address there. The desk never emails these senders."
          >
            <Textarea name="automatedSenders" rows={3} defaultValue={mail.automatedSenders.join("\n")} placeholder={"alerts@example.com\n@monitoring.example.com"} />
            <FieldError name="automatedSenders" />
          </Field>
        </fieldset>
        <fieldset className="mt-3 grid gap-4 rounded-md border border-slate-200 p-3 sm:grid-cols-2">
          <legend className="px-1 text-sm font-medium text-slate-700">Sender check</legend>
          <Field label="Check senders" name="senderCheck" hint="Uses the DMARC, DKIM and SPF results the receiving mail server adds (Authentication-Results); a server that adds none is not checked. Refused mail never becomes a request or a reply; Setup > Mailbox lists it with the reason. The strict choice can refuse mail from your own organisation when it is not signed.">
            <Select name="senderCheck" defaultValue={mail.senderCheck} options={SENDER_CHECKS.map((c) => ({ value: c, label: SENDER_CHECK_LABELS[c] }))} />
            <FieldError name="senderCheck" />
          </Field>
          <Field label="Trusted mail server" name="trustedAuthServer" hint="Optional: the server name that starts its Authentication-Results header (its authserv-id). Empty: the top header counts. Microsoft 365 names none; leave it empty there.">
            <Input name="trustedAuthServer" defaultValue={mail.trustedAuthServer} maxLength={200} placeholder="mx.example.com" />
            <FieldError name="trustedAuthServer" />
          </Field>
        </fieldset>
      </ActionForm>
    </div>
  );
}
