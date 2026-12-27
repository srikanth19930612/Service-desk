import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, PageHeader, Select, Table, Td, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { formatDateTime } from "@/lib/time";
import { vaultReady } from "@/lib/vault/box";
import { CREDENTIAL_KINDS, KEPT_EARLIER_PASSWORDS } from "@/lib/vault/kinds";
import { changeDue, EVENT_TEXT, unlockedUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { archiveAction, changePasswordAction, saveCredentialAction } from "../actions";
import { NotesPanel, PasswordInput, SecretButtons, UnlockBar } from "../vault-ui";
import { VaultOff } from "../vault-off";

const LOG_ROWS = 200;

/** Phase 422: one kept login: its details, its password and the ones before it, its notes and its log. */
export default async function CredentialPage({ params, searchParams }: PageProps<"/passwords/[id]">) {
  const { id } = await params;
  const isNew = id === "new";
  const { actor, scope, siteIds, canReveal, canEdit } = await requireVault(isNew ? "edit" : "view");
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
          events: { orderBy: { at: "desc" }, take: LOG_ROWS },
        },
      });
  if (!isNew && !credential) notFound();
  const [until, customers, sites] = await Promise.all([
    unlockedUntil(actor),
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
  const added = (await searchParams).added === "1";
  const earlier = credential ? credential.secrets.filter((s) => s.version !== credential.currentVersion) : [];

  const details = (
    <>
      <Field label="System name" name="systemName" hint="What it is, as you would say it: Core firewall, NVR at the gate, ERP server.">
        <Input name="systemName" defaultValue={credential?.systemName} required maxLength={200} readOnly={!canEdit} />
        <FieldError name="systemName" />
      </Field>
      <Field label="Kind" name="kind">
        <Select name="kind" options={Object.entries(CREDENTIAL_KINDS).map(([value, label]) => ({ value, label }))} defaultValue={credential?.kind ?? "other"} disabled={!canEdit} />
        <FieldError name="kind" />
      </Field>
      <Field label="Customer" name="customerId">
        <Select name="customerId" options={customers.map((c) => ({ value: c.id, label: choiceLabel(c.name, c.isActive) }))} placeholder="— None —" defaultValue={credential?.customerId ?? ""} disabled={!canEdit} />
        <FieldError name="customerId" />
      </Field>
      <Field label="Site" name="siteId" hint="A site that belongs to a customer sets the customer by itself.">
        <Select
          name="siteId"
          options={sites.map((s) => ({ value: s.id, label: s.customer && s.customer.name !== s.name ? `${choiceLabel(s.name, s.isActive)} (${s.customer.name})` : choiceLabel(s.name, s.isActive) }))}
          placeholder="— None —"
          defaultValue={credential?.siteId ?? ""}
          disabled={!canEdit}
        />
        <FieldError name="siteId" />
      </Field>
      <Field label="Host name" name="hostname" hint="The device's own name on the network, such as SRV-DC01.">
        <Input name="hostname" defaultValue={credential?.hostname ?? undefined} maxLength={255} readOnly={!canEdit} spellCheck={false} />
        <FieldError name="hostname" />
      </Field>
      <Field label="Address" name="address" hint="An IP address or a web address.">
        <Input name="address" defaultValue={credential?.address ?? undefined} maxLength={255} readOnly={!canEdit} />
        <FieldError name="address" />
      </Field>
      <Field label="Port" name="port">
        <Input name="port" inputMode="numeric" defaultValue={credential?.port ?? undefined} maxLength={5} readOnly={!canEdit} className="w-28" />
        <FieldError name="port" />
      </Field>
      <Field label="User name" name="username">
        <Input name="username" defaultValue={credential?.username ?? undefined} maxLength={200} autoComplete="off" spellCheck={false} readOnly={!canEdit} />
        <FieldError name="username" />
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
        <PageHeader back={{ href: "/passwords", label: "Passwords" }} title="Add a login" />
        <UnlockBar until={until?.toISOString() ?? null} />
        <ActionForm action={saveCredentialAction.bind(null, null)} submitLabel="Add">
          {details}
          <Field label="Password" name="password">
            <PasswordInput />
            <FieldError name="password" />
          </Field>
          <Field label="Notes" name="notes" hint="Sealed like the password: a PIN, an enable password, where the console cable is.">
            <Textarea name="notes" rows={3} maxLength={4000} spellCheck={false} />
            <FieldError name="notes" />
          </Field>
        </ActionForm>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        back={{ href: "/passwords", label: "Passwords" }}
        title={credential.systemName}
        description={credential.isArchived ? "Archived" : undefined}
        actions={
          canEdit ? (
            <ConfirmButton
              action={archiveAction.bind(null, credential.id, !credential.isArchived)}
              label={credential.isArchived ? "Restore" : "Archive"}
              confirm={credential.isArchived ? undefined : "Archive this login? It leaves the list; nothing is deleted, and it can be restored."}
            />
          ) : null
        }
      />
      {added ? (
        <p role="status" className="mb-4 max-w-3xl rounded-md border border-green-200 bg-green-50 px-3 py-2 text-[0.8125rem] text-green-800">
          Added. The password is sealed.
        </p>
      ) : null}
      <UnlockBar until={until?.toISOString() ?? null} />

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
      {canEdit ? <ActionForm action={saveCredentialAction.bind(null, credential.id)}>{details}</ActionForm> : <div className="max-w-2xl space-y-4">{details}</div>}

      <h2 className="mb-2 mt-8 text-base font-semibold text-sd-title">Earlier passwords</h2>
      {earlier.length === 0 ? (
        <p className="text-[0.8125rem] text-sd-muted">None yet. When the password is changed, the one before is kept here, up to {KEPT_EARLIER_PASSWORDS}.</p>
      ) : (
        <Table head={["Version", "In use from", "Set by", "Password"]}>
          {earlier.map((s) => (
            <tr key={s.version}>
              <Td>{s.version}</Td>
              <Td className="whitespace-nowrap">{formatDateTime(s.createdAt)}</Td>
              <Td>{s.createdBy?.name ?? "—"}</Td>
              <Td className="whitespace-nowrap">
                <SecretButtons id={credential.id} version={s.version} canReveal={canReveal} unlocked={unlocked} name={`${credential.systemName}, version ${s.version}`} />
              </Td>
            </tr>
          ))}
        </Table>
      )}

      <h2 className="mb-2 mt-8 text-base font-semibold text-sd-title">Log</h2>
      <Table head={["When", "Who", "What", "Detail", "From"]}>
        {credential.events.map((e) => (
          <tr key={e.id}>
            <Td className="whitespace-nowrap">{formatDateTime(e.at)}</Td>
            <Td>{e.actorName}</Td>
            <Td>{EVENT_TEXT[e.action as keyof typeof EVENT_TEXT] ?? e.action}</Td>
            <Td>{e.detail ?? "—"}</Td>
            <Td className="whitespace-nowrap">{e.ipAddress ?? "—"}</Td>
          </tr>
        ))}
      </Table>
      {credential.events.length === LOG_ROWS ? <p className="mt-2 text-xs text-sd-muted">The latest {LOG_ROWS} entries. The full log is under Passwords, Log.</p> : null}
      <p className="mt-2 text-xs text-sd-muted">Added by {credential.createdBy?.name ?? "someone no longer here"} on {formatDateTime(credential.createdAt)}.</p>
    </div>
  );
}