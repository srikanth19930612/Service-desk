import Link from "next/link";
import { Badge, Button, ButtonLink, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/time";
import { vaultReady } from "@/lib/vault/box";
import { CREDENTIAL_KINDS, isCredentialKind, kindCounts, kindLabel } from "@/lib/vault/kinds";
import { changeDue, unlockedUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { SecretButtons, UnlockBar } from "./vault-ui";
import { VaultOff } from "./vault-off";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
const LIST_LIMIT = 500;

/** The customer and the site, once each. */
const placeOf = (c: { customer: { name: string } | null; site: { name: string } | null }) => [c.customer?.name, c.site?.name].filter((v, i, all) => v && all.indexOf(v) === i).join(" / ");

/**
 * Phase 422: the logins kept for customers' systems. What and where is listed; a password only on Show or Copy.
 * Phase 510: site by site, each with how many logins of each kind it has.
 */
export default async function PasswordsPage({ searchParams }: PageProps<"/passwords">) {
  const { actor, scope, canReveal, canEdit, siteIds } = await requireVault("view");
  const sp = await searchParams;
  const q = one(sp.q);
  const customerId = one(sp.customer);
  const siteId = one(sp.site);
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

  const contains = { contains: q, mode: "insensitive" as const };
  const where: Prisma.CredentialWhereInput = {
    AND: [
      scope,
      { isArchived: archived },
      customerId ? { customerId } : {},
      siteId ? { siteId } : {},
      isCredentialKind(kind) ? { kind } : {},
      q ? { OR: [{ systemName: contains }, { hostname: contains }, { address: contains }, { username: contains }, { customer: { name: contains } }, { site: { name: contains } }] } : {},
    ],
  };
  const [until, customers, sites, rows, counted] = await Promise.all([
    unlockedUntil(actor),
    db.customer.findMany({ where: { credentials: { some: scope } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.site.findMany({ where: { credentials: { some: scope } }, orderBy: { name: "asc" }, select: { id: true, name: true, customer: { select: { name: true } } } }),
    db.credential.findMany({
      where,
      // Those of one site stand together; logins with no site come last.
      orderBy: [{ customer: { name: "asc" } }, { customerId: "asc" }, { site: { name: "asc" } }, { siteId: "asc" }, { kind: "asc" }, { systemName: "asc" }, { hostname: "asc" }, { username: "asc" }],
      take: LIST_LIMIT + 1,
      select: { id: true, systemName: true, kind: true, hostname: true, address: true, port: true, username: true, rotateEveryDays: true, passwordChangedAt: true, customerId: true, siteId: true, customer: { select: { name: true } }, site: { select: { name: true } } },
    }),
    // Counted by the database, so a site's count is right when the list is cut off.
    db.credential.groupBy({ by: ["customerId", "siteId", "kind"], where, _count: { _all: true } }),
  ]);
  const shown = rows.slice(0, LIST_LIMIT);
  const placeKey = (c: { customerId: string | null; siteId: string | null }) => `${c.customerId ?? ""}|${c.siteId ?? ""}`;
  const countsOf = (c: { customerId: string | null; siteId: string | null }) => kindCounts(counted.filter((n) => placeKey(n) === placeKey(c)).map((n) => ({ kind: n.kind, n: n._count._all })));

  return (
    <div>
      {header}
      <UnlockBar until={until?.toISOString() ?? null} />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2" role="search" aria-label="Find a login">
        <div className="w-64 max-w-full">
          <Input name="q" defaultValue={q} placeholder="System, host name, address, user name" aria-label="Find" />
        </div>
        <div className="w-56 max-w-full">
          <Select name="customer" aria-label="Customer" options={customers.map((c) => ({ value: c.id, label: c.name }))} placeholder="All customers" defaultValue={customerId} />
        </div>
        <div className="w-56 max-w-full">
          <Select
            name="site"
            aria-label="Site"
            options={sites.map((s) => ({ value: s.id, label: s.customer && s.customer.name !== s.name ? `${s.name} (${s.customer.name})` : s.name }))}
            placeholder="All sites"
            defaultValue={siteId}
          />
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
        <p className="rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">{q || customerId || siteId || kind || archived ? "No login matches." : "No logins are kept yet."}</p>
      ) : (
        <Table head={["System", "Host name", "Address", "User name", "Password changed", "Password"]}>
          {shown.flatMap((c, i) => [
            i === 0 || placeKey(c) !== placeKey(shown[i - 1]) ? (
              <tr key={`site-${placeKey(c)}`} className="bg-sd-canvas" data-site-group>
                <th scope="colgroup" colSpan={6} className="px-4 py-2 text-left font-normal">
                  <span className="sticky left-4 inline-block max-w-[calc(100vw-5rem)]">
                    <span className="font-semibold text-sd-title">
                      {c.siteId && c.siteId !== siteId ? (
                        <Link href={`/passwords?site=${c.siteId}${archived ? "&archived=1" : ""}`} className="hover:underline">
                          {placeOf(c)}
                        </Link>
                      ) : (
                        placeOf(c) || "No customer or site"
                      )}
                    </span>
                    <span className="ml-3 text-xs text-sd-muted">{countsOf(c)}</span>
                  </span>
                </th>
              </tr>
            ) : null,
            <tr key={c.id} className="hover:bg-slate-50">
              <Td>
                <span className="block min-w-40">
                  <Link href={`/passwords/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                    {c.systemName}
                  </Link>
                  <span className="block text-xs text-sd-muted">{kindLabel(c.kind)}</span>
                </span>
              </Td>
              <Td className="whitespace-nowrap">{c.hostname ?? "—"}</Td>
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
            </tr>,
          ])}
        </Table>
      )}
      {rows.length > LIST_LIMIT ? <p className="mt-3 text-xs text-sd-muted">The first {LIST_LIMIT} are listed. Narrow the list with the boxes above.</p> : null}
    </div>
  );
}