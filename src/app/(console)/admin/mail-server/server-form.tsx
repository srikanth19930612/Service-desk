"use client";
// One side's mail form (outgoing or incoming): an SMTP or IMAP server, or Microsoft 365. Its own
// state, so Test connection keeps what was typed; it starts over from the saved values whenever
// they change (the page keys it by them).
import { startTransition, useActionState, useState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import type { FormState } from "@/lib/form";
import { useFieldErrorFocus } from "@/components/form-errors";

type Defaults = {
  kind: "server" | "graph";
  host: string;
  port: string;
  security: string;
  user: string;
  address?: string;
  mailbox?: string;
  tenant: string;
  clientId: string;
  graphMailbox: string;
  folder?: string;
};

const SECURITY = [
  { value: "ssl", label: "SSL/TLS" },
  { value: "starttls", label: "STARTTLS" },
  { value: "none", label: "None" },
];

export function MailServerForm({
  side,
  action,
  defaults,
  saved,
  secretSaved,
  canKeepPasswords,
}: {
  side: "outgoing" | "incoming";
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults: Defaults;
  /** Saved here (else the server configuration's are in use). */
  saved: boolean;
  /** A password (server) or client secret (Microsoft 365) is saved for the saved kind. */
  secretSaved: boolean;
  canKeepPasswords: boolean;
}) {
  const [state, formAction, pending] = useActionState(async (prev: FormState, data: FormData) => action(prev, data), undefined);
  const [kind, setKind] = useState(defaults.kind);
  const form = useFieldErrorFocus(state);
  const id = (f: string) => `${side}-${f}`;
  const errors = (f: string) => state?.fieldErrors?.[f];
  const incoming = side === "incoming";
  // The saved password or secret is only offered back for the kind it belongs to.
  const keeps = saved && secretSaved && kind === defaults.kind;
  const secretHint = (what: string, same: string) =>
    !canKeepPasswords
      ? `${what} can be tested here but not saved until SETTINGS_SECRET_KEY is set in the server configuration.`
      : keeps
        ? `Saved. Leave it empty to keep it; it has to be entered again if the ${same} changes.`
        : "Never shown again once saved.";
  return (
    <form
      ref={form}
      action={formAction}
      // Submitted by hand so React does not reset the fields: Test connection keeps what was typed.
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(e.currentTarget, submitter instanceof HTMLButtonElement ? submitter : undefined);
        startTransition(() => formAction(data));
      }}
      aria-label={incoming ? "Incoming server" : "Outgoing server"}
      className="space-y-3"
      noValidate
    >
      <Field label="Server type" name="kind" id={id("kind")}>
        <Select
          name="kind"
          id={id("kind")}
          value={kind}
          onChange={(e) => setKind(e.target.value === "graph" ? "graph" : "server")}
          className="max-w-xs"
          options={[
            { value: "server", label: incoming ? "IMAP server" : "SMTP server" },
            { value: "graph", label: "Microsoft 365" },
          ]}
        />
      </Field>

      {kind === "graph" ? (
        <>
          <p className="text-xs text-slate-500">
            Signs in as an app registered in Microsoft Entra, with the Microsoft Graph application permission{" "}
            {incoming ? "Mail.ReadWrite" : "Mail.Send, and Mail.ReadWrite for mails with files over about 2 MB"}; see docs/MICROSOFT-365.md for the steps.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Directory (tenant) ID" name="tenant" id={id("tenant")} error={errors("tenant")} hint="Or the tenant's domain, such as contoso.onmicrosoft.com.">
              <Input name="tenant" id={id("tenant")} defaultValue={defaults.tenant} autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Application (client) ID" name="clientId" id={id("clientId")} error={errors("clientId")}>
              <Input name="clientId" id={id("clientId")} defaultValue={defaults.clientId} autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Client secret" name="secret" id={id("secret")} error={errors("secret")} hint={secretHint("A client secret", "tenant, application or mailbox")}>
              <Input name="secret" id={id("secret")} type="password" autoComplete="new-password" placeholder={keeps ? "••••••••" : ""} />
            </Field>
            <Field
              label="Mailbox"
              name="graphMailbox"
              id={id("graphMailbox")}
              error={errors("mailbox")}
              hint={incoming ? "The support mailbox mail is read from." : "The support address: mail is sent from it, and mail from it is never a new request."}
            >
              <Input name="graphMailbox" id={id("graphMailbox")} type="email" defaultValue={defaults.graphMailbox} />
            </Field>
          </div>
          {incoming ? (
            <Field label="Folder" name="folder" id={id("folder")} error={errors("folder")} hint="Inbox, or a folder's name at the top of the mailbox or inside the Inbox.">
              <Input name="folder" id={id("folder")} defaultValue={defaults.folder} className="max-w-xs" />
            </Field>
          ) : null}
        </>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-[1fr_7rem_9rem]">
            <Field label="Server name or IP address" name="host" id={id("host")} error={errors("host")}>
              <Input name="host" id={id("host")} defaultValue={defaults.host} autoComplete="off" spellCheck={false} placeholder={incoming ? "imap.example.com" : "smtp.example.com"} />
            </Field>
            <Field label="Port" name="port" id={id("port")} error={errors("port")}>
              <Input name="port" id={id("port")} defaultValue={defaults.port} inputMode="numeric" />
            </Field>
            <Field label="Security" name="security" id={id("security")} error={errors("security")}>
              <Select name="security" id={id("security")} defaultValue={defaults.security} options={SECURITY} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="User name" name="user" id={id("user")} error={errors("user")} hint={incoming ? undefined : "Leave empty when the server takes mail without signing in."}>
              <Input name="user" id={id("user")} defaultValue={defaults.user} autoComplete="off" spellCheck={false} />
            </Field>
            <Field label="Password" name="password" id={id("password")} error={errors("password")} hint={secretHint("Passwords", "server, port, security or user name")}>
              <Input name="password" id={id("password")} type="password" autoComplete="new-password" placeholder={keeps ? "••••••••" : ""} />
            </Field>
          </div>
          {incoming ? (
            <Field label="Folder" name="mailbox" id={id("mailbox")} error={errors("mailbox")} hint="The folder new mail is read from.">
              <Input name="mailbox" id={id("mailbox")} defaultValue={defaults.mailbox} className="max-w-xs" />
            </Field>
          ) : (
            <Field label="Email address" name="address" id={id("address")} error={errors("address")} hint="The support address: mail is sent from it, and mail from it is never a new request.">
              <Input name="address" id={id("address")} type="email" defaultValue={defaults.address} className="max-w-md" />
            </Field>
          )}
        </>
      )}
      {state?.error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : state?.message ? (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="op" value="save" disabled={pending}>
          Save
        </Button>
        <Button type="submit" name="op" value="test" variant="secondary" disabled={pending}>
          {pending ? "Working…" : "Test connection"}
        </Button>
        {saved ? (
          <Button
            type="submit"
            name="op"
            value="clear"
            variant="secondary"
            disabled={pending}
            className="ml-auto"
            onClick={(e) => {
              if (!window.confirm("Forget these settings and their password or secret, and use the server configuration's again?")) e.preventDefault();
            }}
          >
            Use the server configuration
          </Button>
        ) : null}
      </div>
    </form>
  );
}
