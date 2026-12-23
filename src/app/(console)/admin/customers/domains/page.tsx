import { ActionForm, FieldError } from "@/components/action-form";
import { Button, PageHeader, Select, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { linkedNotice } from "@/lib/customers/notice";
import { looseDomains } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { giveDomainAction } from "../actions";

/** Phase 421: the mail domains requesters write from that belong to no customer yet. */
export default async function LooseDomainsPage({ searchParams }: PageProps<"/admin/customers/domains">) {
  await requireAdmin("admin.organization");
  const linked = linkedNotice((await searchParams).linked);
  const [domains, customers] = await Promise.all([looseDomains(), db.customer.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  const options = customers.map((c) => ({ value: c.id, label: c.name }));
  return (
    <div>
      <PageHeader
        back={{ href: "/admin/customers", label: "Customers" }}
        title="Mail domains without a customer"
        description="Requesters who belong to no customer, by the mail domain they write from. Give a domain to a customer and its people, and their requests that name no customer, are tied to it. Later mail from that domain goes to the same customer by itself."
      />
      {linked ? (
        <p role="status" className="mb-4 max-w-3xl rounded-md border border-green-200 bg-green-50 px-3 py-2 text-[0.8125rem] text-green-800">
          {linked}
        </p>
      ) : null}
      {domains.length === 0 ? (
        <p className="rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">Every requester already belongs to a customer.</p>
      ) : customers.length === 0 ? (
        <p className="mb-4 rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">Add a customer first; then give it its mail domains here.</p>
      ) : null}
      {domains.length ? (
        <Table head={["Mail domain", "People", "Requests", "Customer"]}>
          {domains.map((d) => (
            <tr key={d.domain} className="align-top hover:bg-slate-50">
              <Td>{d.domain}</Td>
              <Td>{d.people}</Td>
              <Td>{d.requests}</Td>
              <Td>
                {d.refusal ? (
                  <span className="text-sm text-sd-muted">{d.isPublic ? "A public mail service: set each person's customer on their own page." : "Shared by many companies: it cannot belong to one customer."}</span>
                ) : customers.length ? (
                  <ActionForm action={giveDomainAction.bind(null, d.domain)} hideSubmit className="space-y-1">
                    <div className="flex items-center gap-2">
                      <div className="w-56 shrink-0">
                        <Select name="customerId" aria-label={`Customer for ${d.domain}`} options={options} placeholder="— Choose —" defaultValue="" />
                      </div>
                      <Button type="submit" variant="secondary" className="shrink-0 whitespace-nowrap">
                        Give to customer
                      </Button>
                    </div>
                    <FieldError name="customerId" />
                  </ActionForm>
                ) : (
                  "—"
                )}
              </Td>
            </tr>
          ))}
        </Table>
      ) : null}
    </div>
  );
}