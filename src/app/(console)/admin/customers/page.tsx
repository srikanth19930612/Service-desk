import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { madeNotice } from "@/lib/customers/notice";
import { db } from "@/lib/db";

/** Phase 421: the customer companies the desk serves. */
export default async function CustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  await requireAdmin("admin.organization");
  const made = madeNotice((await searchParams).made);
  const [customers, sitesLeft] = await Promise.all([
    db.customer.findMany({
      orderBy: { name: "asc" },
      include: {
        domains: { select: { domain: true }, orderBy: { domain: "asc" } },
        accountManager: { select: { name: true } },
        _count: { select: { sites: true, people: true, requests: { where: { isDeleted: false, status: { statusType: { not: "COMPLETED" } } } } } },
      },
    }),
    db.site.count({ where: { customerId: null } }),
  ]);
  return (
    <div>
      <PageHeader
        title="Customers"
        description="The companies you serve. A customer has sites, the mail domains its people write from, people and requests. A request takes its requester's customer."
        actions={
          <>
            <ButtonLink href="/admin/customers/domains" variant="secondary">
              Mail domains without a customer
            </ButtonLink>
            {sitesLeft ? (
              <ButtonLink href="/admin/customers/from-sites" variant="secondary">
                Make customers from sites
              </ButtonLink>
            ) : null}
            <ButtonLink href="/admin/customers/new">New customer</ButtonLink>
          </>
        }
      />
      {made ? (
        <p role="status" className="mb-4 max-w-3xl rounded-md border border-green-200 bg-green-50 px-3 py-2 text-[0.8125rem] text-green-800">
          {made}
        </p>
      ) : null}
      {customers.length === 0 ? (
        <p className="rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">
          No customers yet. Add one, or make them from the sites you already have.
        </p>
      ) : (
        <Table head={["Name", "Mail domains", "Sites", "People", "Open requests", "Account manager", "Status"]}>
          {customers.map((c) => (
            <tr key={c.id} className="hover:bg-slate-50">
              <Td>
                <span className="block min-w-48">
                  <Link href={`/admin/customers/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                    {c.name}
                  </Link>
                  {c.code ? <span className="ml-2 text-xs text-sd-muted">{c.code}</span> : null}
                </span>
              </Td>
              <Td>{c.domains.length ? c.domains.map((d) => d.domain).join(", ") : "—"}</Td>
              <Td>{c._count.sites}</Td>
              <Td>{c._count.people}</Td>
              <Td>{c._count.requests}</Td>
              <Td>{c.accountManager?.name ?? "—"}</Td>
              <Td>{c.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}