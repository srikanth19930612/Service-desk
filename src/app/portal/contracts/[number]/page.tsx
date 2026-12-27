import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { BackButton, DetailRow, DetailSection, MetaField, MetaSep, ModuleIcon, RecordScreen } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { companyContract, contractsCustomer, seesPortalContracts, type PortalVisit } from "@/lib/portal-contracts";
import { recordNumber } from "@/lib/record-number";
import { formatDate } from "@/lib/time";

// A term's days and a visit's day are calendar days kept at UTC midnight.
const day = (d: Date) => formatDate(d, "UTC");
/** Visits shown of each list; a long contract with many sites has hundreds. */
const SHOWN = 50;

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-sd-border pt-5">
      <h3 id={id} className="mb-2.5 text-[0.875rem] font-semibold text-sd-title">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Visits({ rows, dayHead, empty }: { rows: PortalVisit[]; dayHead: string; empty: string }) {
  return (
    <>
      <Table flush head={[dayHead, "Site"]} empty={empty}>
        {rows.slice(0, SHOWN).map((v) => (
          <tr key={v.id}>
            <Td className="whitespace-nowrap">{v.day ? day(v.day) : "Date to be confirmed"}</Td>
            <Td>{v.site ?? "All sites of the contract"}</Td>
          </tr>
        ))}
      </Table>
      {rows.length > SHOWN ? <p className="mt-2 text-[0.8125rem] text-sd-muted">{`The first ${SHOWN} of ${rows.length} are shown.`}</p> : null}
    </>
  );
}

/**
 * Phase 501: one service contract of the signed-in person's company, to read: its term, what it
 * covers, the promised times and the visits. No price, no internal remark (see portal-contracts).
 * Another company's contract, an ended one, or none is the same "not found".
 */
export default async function PortalContract({ params }: PageProps<"/portal/contracts/[number]">) {
  const user = await requireUser();
  if (!seesPortalContracts(user)) redirect("/service-contracts");
  const customerId = await contractsCustomer(user);
  const number = recordNumber((await params).number);
  const c = customerId && number ? await companyContract(customerId, number) : null;
  if (!c) notFound();
  const { cover } = c;
  const covers = [
    ["Spare parts", cover.spareParts],
    ["Labour and travel", cover.labourTravel],
    ["Support hours", cover.supportHours],
    ["How to reach us", cover.ticketIntake],
    ["Promised uptime", cover.uptime],
  ].filter((r): r is [string, string] => Boolean(r[1]));
  return (
    <RecordScreen
      actions={<BackButton href="/portal/contracts" label="our service contracts" />}
      icon={<ModuleIcon module="contract" size="lg" />}
      reference={c.reference}
      title={c.name}
      badges={<Badge color={c.status.color}>{c.status.label}</Badge>}
      meta={
        <>
          <MetaField label="Starts">{day(c.startDate)}</MetaField>
          <MetaSep />
          <MetaField label="Ends">{day(c.endDate)}</MetaField>
        </>
      }
    >
      <DetailSection title="Contract">
        <DetailRow label="Type">{c.kind}</DetailRow>
        <DetailRow label="Contract number">{c.contractNo}</DetailRow>
        <DetailRow label="Your reference">{c.customerRef}</DetailRow>
        <DetailRow label="Sites covered">{c.allSites ? "All your sites" : c.sites.join(", ")}</DetailRow>
        {covers.map(([label, value]) => (
          <DetailRow key={label} label={label}>
            {value}
          </DetailRow>
        ))}
      </DetailSection>
      {cover.included ? (
        <Part id="contract-included" title="Included services">
          <div className="whitespace-pre-wrap text-[0.875rem] text-sd-text">{cover.included}</div>
        </Part>
      ) : null}
      {cover.exclusions ? (
        <Part id="contract-exclusions" title="Not included">
          <div className="whitespace-pre-wrap text-[0.875rem] text-sd-text">{cover.exclusions}</div>
        </Part>
      ) : null}
      <Part id="contract-coming" title="Coming visits">
        <Visits rows={c.visits.coming} dayHead="Planned for" empty="No visit is planned." />
      </Part>
      {c.visits.done.length ? (
        <Part id="contract-done" title="Visits done">
          <Visits rows={c.visits.done} dayHead="Done on" empty="" />
        </Part>
      ) : null}
      {c.targets.length ? (
        <Part id="contract-targets" title="Promised times">
          <Table flush head={["Priority", "We answer within", "On site within", "Solved within"]}>
            {c.targets.map((t) => (
              <tr key={t.priority}>
                <Td>{t.priority}</Td>
                <Td>{t.response}</Td>
                <Td>{t.onsite ?? "—"}</Td>
                <Td>{t.resolution}</Td>
              </tr>
            ))}
          </Table>
        </Part>
      ) : null}
      {c.items.length ? (
        <Part id="contract-items" title="Systems covered">
          <Table flush head={["System", "Item", "Quantity", "Site"]}>
            {c.items.map((a) => (
              <tr key={a.id}>
                <Td>{a.system}</Td>
                <Td>{a.item}</Td>
                <Td>{a.quantity}</Td>
                <Td>{a.site ?? "Any covered site"}</Td>
              </tr>
            ))}
          </Table>
        </Part>
      ) : null}
    </RecordScreen>
  );
}