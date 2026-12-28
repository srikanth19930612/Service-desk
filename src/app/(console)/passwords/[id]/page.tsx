import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, PageHeader, Select, Table, Td, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { formatDateTime, formatTime } from "@/lib/time";
import { vaultReady } from "@/lib/vault/box";
import { can } from "@/lib/auth/session";
import { ADD_KINDS, CREDENTIAL_KINDS, isCredentialKind, KEPT_EARLIER_PASSWORDS, KIND_GROUPS, whatOf, type AddWhat } from "@/lib/vault/kinds";
import { changeDue, unlockedUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { archiveAction, changePasswordAction, saveCredentialAction } from "../actions";
import { NotesPanel, PasswordInput, SecretButtons, UnlockBar } from "../vault-ui";
import { VaultOff } from "../vault-off";

/** What the form says for hardware and for an application: the same boxes, in the words of each. */
const WORDS: Record<AddWhat, { title: string; name: string; hostname: string; hostnameHint: string; address: string; addressHint: string }> = {
  hardware: { title: "Add hardware", name: "What it is, as you would say it: File server, Core switch, Main storage.", hostname: "Host name", hostnameHint: "Its own name on the network, such as SMP-SRV-03.", address: "IP address", addressHint: "" },
  application: { title: "Add application", name: "What it is called: ERP, Payroll software, Camera software.", hostname: "Runs on (host name)", hostnameHint: "The server it is installed on, if there is one.", address: "Web address or IP address", addressHint: "Where people open it." },
};

/** Phase 422: one kept login: its details, its password and the ones before it, and its notes. */
export default async function CredentialPage({ params, searchParams }: PageProps<"/passwords/[id]">) {
  const { id } = await params;
  const isNew = id === "new";
  const vault = await requireVault(isNew ? "edit" : "view");
  const { user, actor, scope, siteIds } = vault;
  if (!vaultReady()) {
    return (
      <div>
        <PageHeader back={{ href: "/passwords", label: "Passwords" }} title="Passwords" />
        <VaultOff />
      </div>
    );
  }
  const credential = isNew
    ? null
    : await db.credential.findFirst({
        where: { AND: [{ id }, scope] },
        include: {
          asset: { select: { tag: true, name: true } },
          createdBy: { select: { name: true } },
          secrets: { orderBy: { version: "desc" }, select: { version: true, createdAt: true, createdBy: { select: { name: true } } } },
        },
      });
  if (!isNew && !credential) notFound();
  // What they may do with this one: someone may see more sites than they may change.
  const canReveal = credential ? vault.mayReveal(credential.siteId) : vault.canReveal;
  const canEdit = credential ? vault.mayEdit(credential.siteId) : vault.canEdit;
  const [until, me, customers, sites] = await Promise.all([
    unlockedUntil(actor),
    db.user.findUnique({ where: { id: actor.id }, select: { totpEnabledAt: true } }),
    // Someone limited to their sites sees the customers of those sites, not the whole list.
    db.customer.findMany({
      where: { AND: [siteIds ? { OR: [{ sites: { some: { id: { in: [...siteIds] } } } }, { id: credential?.customerId ?? "" }] } : {}, listedOrChosen({ isActive: true }, credential?.customerId ? [credential.customerId] : [])] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, isActive: true },
    }),
    db.site.findMany({
      where: { AND: [siteIds ? { id: { in: [...siteIds] } } : {}, listedOrChosen({ isActive: true }, credential?.siteId ? [credential.siteId] : [])] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, isActive: true, customer: { select: { name: true } } },
    }),
  ]);
  const unlocked = !!until;
  const appReady = !!me?.totpEnabledAt;
  const sp = await searchParams;
  // From a site's own "Add": that site and type are chosen already.
  const forSite = typeof sp.site === "string" && sites.some((s) => s.id === sp.site) ? sp.site : "";
  const asked = typeof sp.kind === "string" && isCredentialKind(sp.kind) ? sp.kind : null;
  const what: AddWhat = credential ? whatOf(credential.kind) : sp.for === "application" || sp.for === "hardware" ? sp.for : whatOf(asked ?? "server");
  const forKind = asked && (ADD_KINDS[what] as readonly string[]).includes(asked) ? asked : ADD_KINDS[what][0];
  const words = WORDS[what];
  const siteOf = (id: string | null) => (id ? `/passwords?site=${id}` : "/passwords");
  const earlier = credential ? credential.secrets.filter((s) => s.version !== credential.currentVersion) : [];

  const kinds = (credential ? KIND_GROUPS.map((g) => g.kind) : ADD_KINDS[what]).map((k) => ({ value: k, label: CREDENTIAL_KINDS[k] }));
  const site = (
      <Field label="Site" name="siteId">
        <Select
          name="siteId"
          options={sites.map((s) => ({ value: s.id, label: s.customer && s.customer.name !== s.name ? `${choiceLabel(s.name, s.isActive)} (${s.customer.name})` : choiceLabel(s.name, s.isActive) }))}
          placeholder={credential ? "— None —" : "Choose a site"}
          defaultValue={credential?.siteId ?? forSite}
          required={!credential}
          disabled={!canEdit}
        />
        <FieldError name="siteId" />
      </Field>
  );
  const main = (
    <>
      {site}
      <Field label="Type" name="kind">
        <Select name="kind" options={kinds} defaultValue={credential ? credential.kind : forKind} disabled={!canEdit} />
        <FieldError name="kind" />
      </Field>
      <Field label="Name" name="systemName" hint={words.name}>
        <Input name="systemName" defaultValue={credential?.systemName} required maxLength={200} readOnly={!canEdit} />
        <FieldError name="systemName" />
      </Field>
      <Field label={words.hostname} name="hostname" hint={words.hostnameHint}>
        <Input name="hostname" defaultValue={credential?.hostname ?? undefined} maxLength={255} readOnly={!canEdit} spellCheck={false} />
        <FieldError name="hostname" />
      </Field>
      <Field label={words.address} name="address" hint={words.addressHint || undefined}>
        <Input name="address" defaultValue={credential?.address ?? undefined} maxLength={255} readOnly={!canEdit} />
        <FieldError name="address" />
      </Field>
      <Field label="User name" name="username">
        <Input name="username" defaultValue={credential?.username ?? undefined} maxLength={200} autoComplete="off" spellCheck={false} readOnly={!canEdit} />
        <FieldError name="username" />
      </Field>
    </>
  );
  const more = (
    <>
      {credential ? (
        <Field label="Customer" name="customerId" hint="Only for a password that has no site.">
          <Select name="customerId" options={customers.map((c) => ({ value: c.id, label: choiceLabel(c.name, c.isActive) }))} placeholder="— None —" defaultValue={credential.customerId ?? ""} disabled={!canEdit} />
          <FieldError name="customerId" />
        </Field>
      ) : null}
      <Field label="Port" name="port">
        <Input name="port" inputMode="numeric" defaultValue={credential?.port ?? undefined} maxLength={5} readOnly={!canEdit} className="w-28" />
        <FieldError name="port" />
      </Field>
      <Field label="Asset tag" name="assetTag" hint="Optional: the tag of the asset this login is for.">
        <Input name="assetTag" defaultValue={credential?.asset?.tag ?? undefined} maxLength={100} readOnly={!canEdit} />
        <FieldError name="assetTag" />
      </Field>
      <Field label="Change every (days)" name="rotateEveryDays" hint="Leave empty for no rule. Past this many days the list marks the password as due.">
        <Input name="rotateEveryDays" inputMode="numeric" defaultValue={credential?.rotateEveryDays ?? undefined} maxLength={4} readOnly={!canEdit} className="w-28" />
        <FieldError name="rotateEveryDays" />
      </Field>
    </>
  );

  if (!credential) {
    return (
      <div>
        <PageHeader back={{ href: siteOf(forSite), label: "Passwords" }} title={words.title} description="With its user name and password. The password is stored safely." />
        <UnlockBar until={until?.toISOString() ?? null} time={formatTime(until)} appReady={appReady} />
        <Card className="max-w-2xl p-5">
          <ActionForm action={saveCredentialAction.bind(null, null)} submitLabel="Add">
            {main}
            <Field label="Password" name="password" hint="The one in use today. For a new one, press Generate and set it on the device too.">
              <PasswordInput />
              <FieldError name="password" />
            </Field>
            <Field label="Notes" name="notes" hint="Kept as safely as the password: a PIN, an enable password, where the console cable is.">
              <Textarea name="notes" rows={2} maxLength={4000} spellCheck={false} />
              <FieldError name="notes" />
            </Field>
            <details className="rounded border border-sd-border">
              <summary className="cursor-pointer px-3 py-2.5 text-[0.8125rem] font-semibold text-indigo-700">More details (port, asset tag, change every so many days)</summary>
              <div className="space-y-4 border-t border-sd-border p-3">{more}</div>
            </details>
          </ActionForm>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        back={{ href: siteOf(credential.siteId), label: "Passwords" }}
        title={credential.systemName}
        description={[credential.isArchived ? "Archived" : "", CREDENTIAL_KINDS[isCredentialKind(credential.kind) ? credential.kind : "other"], sites.find((s) => s.id === credential.siteId)?.name ?? ""].filter(Boolean).join(", ")}
        actions={
          canEdit ? (
            <ConfirmButton
              action={archiveAction.bind(null, credential.id, !credential.isArchived)}
              label={credential.isArchived ? "Restore" : "Archive"}
              confirm={credential.isArchived ? undefined : "Archive this password? It leaves the list; nothing is deleted, and it can be restored."}
            />
          ) : null
        }
      />
      <UnlockBar until={until?.toISOString() ?? null} time={formatTime(until)} appReady={appReady} />

      <Card className="mb-6 max-w-3xl space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold text-sd-title">Password</h2>
          <p className="mt-0.5 text-xs text-sd-muted">
            {credential.passwordChangedAt ? `Changed ${formatDateTime(credential.passwordChangedAt)}` : "Never changed"}
            {changeDue(credential) ? " · " : ""}
            {changeDue(credential) ? <Badge color="#d97706">Change due</Badge> : null}
          </p>
        </div>
        <SecretButtons id={credential.id} canReveal={canReveal} unlocked={unlocked} name={credential.systemName} />
        {canEdit ? (
          <ActionForm action={changePasswordAction.bind(null, credential.id)} submitLabel="Change password" className="space-y-3 border-t border-sd-border pt-4">
            <Field label="New password" name="password">
              <PasswordInput />
              <FieldError name="password" />
            </Field>
          </ActionForm>
        ) : null}
      </Card>

      <Card className="mb-6 max-w-3xl space-y-3 p-5">
        <h2 className="text-base font-semibold text-sd-title">Notes</h2>
        <NotesPanel id={credential.id} hasNotes={!!credential.notesSealed} canReveal={canReveal} canEdit={canEdit} until={until?.toISOString() ?? null} />
      </Card>

      <h2 className="mb-2 text-base font-semibold text-sd-title">Details</h2>
      <Card className="max-w-3xl p-5">
        {canEdit ? (
          <ActionForm action={saveCredentialAction.bind(null, credential.id)}>
            {main}
            {more}
          </ActionForm>
        ) : (
          <div className="max-w-2xl space-y-4">
            {main}
            {more}
          </div>
        )}
      </Card>

      <h2 className="mb-2 mt-8 text-base font-semibold text-sd-title">Previous passwords</h2>
      {earlier.length === 0 ? (
        <p className="text-[0.8125rem] text-sd-muted">None yet. When the password is changed, the one before is kept here, up to {KEPT_EARLIER_PASSWORDS}.</p>
      ) : (
        <Table head={["In use from", "Until", "Set by", "Password"]}>
          {earlier.map((s) => (
            <tr key={s.version}>
              <Td className="whitespace-nowrap">{formatDateTime(s.createdAt)}</Td>
              <Td className="whitespace-nowrap">{formatDateTime(credential.secrets.find((n) => n.version === s.version + 1)?.createdAt ?? credential.passwordChangedAt)}</Td>
              <Td>{s.createdBy?.name ?? "—"}</Td>
              <Td className="whitespace-nowrap">
                <SecretButtons id={credential.id} version={s.version} canReveal={canReveal} unlocked={unlocked} name={`${credential.systemName}, version ${s.version}`} />
              </Td>
            </tr>
          ))}
        </Table>
      )}

      <p className="mt-6 text-xs text-sd-muted">
        Added by {credential.createdBy?.name ?? "someone no longer here"} on {formatDateTime(credential.createdAt)}.
        {can(user, "admin.data", "manage") ? (
          <>
            {" "}
            <Link href={`/admin/audit-log?q=${credential.id}`} className="text-indigo-700 underline">
              What was done with it since
            </Link>
          </>
        ) : null}
      </p>
    </div>
  );
}