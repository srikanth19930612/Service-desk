import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { sitesWithoutCustomer } from "@/lib/customers/service";
import { fromSitesAction } from "../actions";

/** Phase 421: sites that were used as customers become customers, each keeping its site. */
export default async function FromSitesPage() {
  await requireAdmin("admin.organization");
  const sites = await sitesWithoutCustomer();
  return (
    <div>
      <PageHeader
        back={{ href: "/admin/customers", label: "Customers" }}
        title="Make customers from sites"
        description="For each site you tick, a customer of the same name is made (or the site joins the customer that already has that name). The site stays as it is and now belongs to that customer; the site's requesters and requests that have no customer get it too. Nothing is deleted, and nothing that already has a customer is changed."
      />
      {sites.length === 0 ? (
        <p className="rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">Every site already belongs to a customer.</p>
      ) : (
        <ActionForm action={fromSitesAction} submitLabel="Make customers">
          <Table head={["", "Site", "Requesters", "Requests", "What happens"]}>
            {sites.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <Td>
                  <input type="checkbox" name="siteIds" value={s.id} aria-label={`Make a customer from ${s.name}`} className="h-4 w-4" />
                </Td>
                <Td>{s.name}</Td>
                <Td>{s.people}</Td>
                <Td>{s.requests}</Td>
                <Td>{s.existing ? `Joins the customer ${s.existing}` : "A new customer is made"}</Td>
              </tr>
            ))}
          </Table>
          <div className="mt-4">
            <Checkbox name="confirm" label="I have read what this changes" />
            <FieldError name="confirm" />
          </div>
        </ActionForm>
      )}
    </div>
  );
}