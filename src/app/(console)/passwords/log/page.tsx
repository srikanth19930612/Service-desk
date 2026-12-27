import Link from "next/link";
import { Button, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { EVENT_TEXT } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
const ROWS = 500;

/** Phase 422: everything done in the vault: who added, changed, showed or copied what, and from where. */
export default async function VaultLogPage({ searchParams }: PageProps<"/passwords/log">) {
  const { scope } = await requireVault("edit");
  const sp = await searchParams;
  const who = one(sp.who);
  const action = one(sp.action);
  const q = one(sp.q);
  const siteId = one(sp.site);
  // The log of the logins within reach; entries of logins that are gone show only to those who see all.
  const reach = Object.keys(scope).length ? { credential: scope } : {};
  const [people, sites, events] = await Promise.all([
    db.user.findMany({ where: { credentialEvents: { some: reach } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.site.findMany({ where: { credentials: { some: scope } }, orderBy: { name: "asc" }, select: { id: true, name: true, customer: { select: { name: true } } } }),
    db.credentialEvent.findMany({
      include: { credential: { select: { customer: { select: { name: true } }, site: { select: { name: true } } } } },
      where: { AND: [reach, siteId ? { credential: { siteId } } : {}, who ? { actorId: who } : {}, Object.hasOwn(EVENT_TEXT, action) ? { action } : {}, q ? { label: { contains: q, mode: "insensitive" } } : {}] },
      orderBy: { at: "desc" },
      take: ROWS,
    }),
  ]);
  return (
    <div>
      <PageHeader back={{ href: "/passwords", label: "Passwords" }} title="Passwords log" description="Who added, changed, showed or copied which login, when and from where. No password is ever written here." />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2" role="search" aria-label="Narrow the log">
        <div className="w-56 max-w-full">
          <Input name="q" defaultValue={q} placeholder="System name" aria-label="System name" />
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
        <div className="w-56 max-w-full">
          <Select name="who" aria-label="Who" options={people.map((p) => ({ value: p.id, label: p.name }))} placeholder="Everyone" defaultValue={who} />
        </div>
        <div className="w-48 max-w-full">
          <Select name="action" aria-label="What" options={Object.entries(EVENT_TEXT).map(([value, label]) => ({ value, label }))} placeholder="Everything" defaultValue={Object.hasOwn(EVENT_TEXT, action) ? action : ""} />
        </div>
        <Button type="submit" variant="secondary">
          Find
        </Button>
      </form>
      {events.length === 0 ? (
        <p className="rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">Nothing in the log matches.</p>
      ) : (
        <Table head={["When", "Who", "What", "Login", "Customer and site", "Detail", "From"]}>
          {events.map((e) => (
            <tr key={e.id}>
              <Td className="whitespace-nowrap">{formatDateTime(e.at)}</Td>
              <Td>{e.actorName}</Td>
              <Td>{EVENT_TEXT[e.action as keyof typeof EVENT_TEXT] ?? e.action}</Td>
              <Td>
                {e.credentialId ? (
                  <Link href={`/passwords/${e.credentialId}`} className="text-indigo-700 hover:underline">
                    {e.label}
                  </Link>
                ) : (
                  e.label
                )}
              </Td>
              <Td>{[e.credential?.customer?.name, e.credential?.site?.name].filter((v, i, all) => v && all.indexOf(v) === i).join(" / ") || "—"}</Td>
              <Td>{e.detail ?? "—"}</Td>
              <Td className="whitespace-nowrap">{e.ipAddress ?? "—"}</Td>
            </tr>
          ))}
        </Table>
      )}
      {events.length === ROWS ? <p className="mt-3 text-xs text-sd-muted">The latest {ROWS} entries. Narrow the log with the boxes above.</p> : null}
    </div>
  );
}