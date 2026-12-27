import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ListScreen, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { companyContracts, contractsCustomer, seesPortalContracts } from "@/lib/portal-contracts";
import { pageNumber } from "@/lib/record-number";
import { formatDate } from "@/lib/time";

const PAGE_SIZE = 25;
// A term's days and a visit's day are calendar days kept at UTC midnight.
const day = (d: Date) => formatDate(d, "UTC");

/**
 * Phase 501: the service contracts of the signed-in person's company, to read. Only for people who
 * may read all of the company's requests, while the Contracts tab is ticked; "not found" for the rest.
 */
export default async function PortalContracts({ searchParams }: PageProps<"/portal/contracts">) {
  const user = await requireUser();
  if (!seesPortalContracts(user)) redirect("/service-contracts");
  const customerId = await contractsCustomer(user);
  if (!customerId) notFound();
  const page = pageNumber((await searchParams).page);
  const { rows, total } = await companyContracts(customerId, { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE });
  return (
    <ListScreen
      selector={<ViewSelector title="Our service contracts" label="Contract views" />}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/portal/contracts?page=${n}`} noun="contracts" />}
      below={<p className="text-[0.8rem] text-sd-muted">The service contracts running for your company. Is one missing or wrong? Raise a request and tell us.</p>}
    >
      <Table flush head={["Contract", "Name", "Type", "Starts", "Ends", "Next visit", "Status"]} empty="No service contract is running for your company.">
        {rows.map((c) => (
          <tr key={c.number}>
            <Td className="whitespace-nowrap font-mono text-sd-ref">{c.reference}</Td>
            <Td>
              <Link href={`/portal/contracts/${c.number}`} className={rowTitleLink}>
                {c.name}
              </Link>
            </Td>
            <Td className="whitespace-nowrap">{c.kind}</Td>
            <Td className="whitespace-nowrap">{day(c.startDate)}</Td>
            <Td className="whitespace-nowrap">{day(c.endDate)}</Td>
            <Td>
              {c.nextVisit ? (
                <>
                  <span className="whitespace-nowrap">{day(c.nextVisit.day)}</span>
                  {c.nextVisit.site ? <span className="block text-[0.75rem] text-sd-muted">{c.nextVisit.site}</span> : null}
                </>
              ) : (
                "—"
              )}
            </Td>
            <Td>
              <Badge color={c.status.color}>{c.status.label}</Badge>
            </Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}