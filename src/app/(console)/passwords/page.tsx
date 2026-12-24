import Link from "next/link";
import { Badge, Button, ButtonLink, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/time";
import { vaultReady } from "@/lib/vault/box";
import { CREDENTIAL_KINDS, isCredentialKind, kindLabel } from "@/lib/vault/kinds";
import { changeDue, unlockedUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { SecretButtons, UnlockBar } from "./vault-ui";
import { VaultOff } from "./vault-off";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
const LIST_LIMIT = 500;

/** Phase 422: the logins kept for customers' systems. What and where is listed; a password only on Show or Copy. */
export default async function PasswordsPage({ searchParams }: PageProps<"/passwords">) {
  const { actor, scope, canReveal, canEdit, siteIds } = await requireVault("view");
  const sp = await searchParams;
  const q = one(sp.q);
  const customerId = one(sp.customer);
  const kind = one(sp.kind);
  const archived = one(sp.archived) === "1";
  const header = (
    <PageHeader
      title="Passwords"
      description="The logins you keep for customers' systems. Passwords are sealed; each one you show or copy is written to its log."
      actions={
        canEdit && vaultReady() ? (
          <>
            {siteIds === null ? (
              <ButtonLink href="/passwords/key" variant="secondary">
                Vault key
              </ButtonLink>
            ) : null}
            <ButtonLink href="/passwords/log" variant="secondary">
              Log
            </ButtonLink>
            <ButtonLink href="/passwords/import" variant="secondary">
              Add from a file
            </ButtonLink>
            <ButtonLink href="/passwords/new">Add a login</ButtonLink>
          </>
        ) : null
      }
    />
  );
  if (!vaultReady()) {
    return (
      <div>
        {header}
        <VaultOff />
      </div>
    );
  }

  const [until, customers, rows] = await Promise.all([
    unlockedUntil(actor),
    db.customer.findMany({ where: { credentials: { some: scope } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.credential.findMany({
      where: {
        AND: [
          scope,
          { isArchived: archived },
          customerId ? { customerId } : {},
          isCredentialKind(kind) ? { kind } : {},
          q
            ? {
                OR: [
                  { systemName: { contains: q, mode: "insensitive" } },
                  { address: { contains: q, mode: "insensitive" } },
                  { username: { contains: q, mode: "insensitive" } },
                  { customer: { name: { contains: q, mode: "insensitive" } } },
                  { site: { name: { contains: q, mode: "insensitive" } } },
                ],
              }
            : {},
        ],
      },
      orderBy: [{ systemName: "asc" }, { username: "asc" }],
      take: LIST_LIMIT + 1,
      select: { id: true, systemName: true, kind: true, address: true, port: true, username: true, rotateEveryDays: true, passwordChangedAt: true, customer: { select: { name: true } }, site: { select: { name: true } } },
    }),
  ]);
  const shown = rows.slice(0, LIST_LIMIT);

  return (
    <div>
      {header}
      <UnlockBar until={until?.toISOString() ?? null} />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2" role="search" aria-label="Find a login">
        <div className="w-64 max-w-full">
          <Input name="q" defaultValue={q} placeholder="System, address, user name, customer" aria-label="Find" />
        </div>
        <div className="w-56 max-w-full">
          <Select name="customer" aria-label="Customer" options={customers.map((c) => ({ value: c.id, label: c.name }))} placeholder="All customers" defaultValue={customerId} />
        </div>
        <div className="w-48 max-w-full">
          <Select name="kind" aria-label="Kind" options={Object.entries(CREDENTIAL_KINDS).map(([value, label]) => ({ value, label }))} placeholder="All kinds" defaultValue={isCredentialKind(kind) ? kind : ""} />
        </div>
        <label className="flex h-[2.375rem] items-center gap-2 text-[0.8125rem] text-sd-text">
          <input type="checkbox" name="archived" value="1" defaultChecked={archived} className="h-4 w-4" />
          Archived
        </label>
        <Button type="submit" variant="secondary">
          Find
        </Button>
      </form>
      {shown.length === 0 ? (
        <p className="rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">{q || customerId || kind || archived ? "No login matches." : "No logins are kept yet."}</p>
      ) : (
        <Table head={["System", "Customer and site", "Address", "User name", "Password changed", "Password"]}>
          {shown.map((c) => (
            <tr key={c.id} className="hover:bg-slate-50">
              <Td>
                <span className="block min-w-40">
                  <Link href={`/passwords/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                    {c.systemName}
                  </Link>
                  <span className="block text-xs text-sd-muted">{kindLabel(c.kind)}</span>
                </span>
              </Td>
              <Td>{[c.customer?.name, c.site?.name].filter((v, i, all) => v && all.indexOf(v) === i).join(" / ") || "—"}</Td>
              <Td className="whitespace-nowrap">{c.address ? `${c.address}${c.port ? `:${c.port}` : ""}` : "—"}</Td>
              <Td>{c.username ?? "—"}</Td>
              <Td className="whitespace-nowrap">
                {c.passwordChangedAt ? formatDate(c.passwordChangedAt) : "—"}
                {changeDue(c) ? (
                  <span className="ml-2">
                    <Badge color="#d97706">Change due</Badge>
                  </span>
                ) : null}
              </Td>
              <Td className="whitespace-nowrap">
                <SecretButtons id={c.id} canReveal={canReveal} unlocked={!!until} name={c.systemName} inRow />
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {rows.length > LIST_LIMIT ? <p className="mt-3 text-xs text-sd-muted">The first {LIST_LIMIT} are listed. Narrow the list with the boxes above.</p> : null}
    </div>
  );
}