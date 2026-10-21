import Link from "next/link";
import { redirect } from "next/navigation";
import { ListScreen, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { CONTRACT_STATE_LABEL, contractState, contractWhereFor, type ContractState } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { pageNumber } from "@/lib/record-number";

const VIEWS = { current: "Current", ending: "Ending soon", ended: "Ended", canceled: "Canceled", all: "All" } as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;
const day = (d: Date) => d.toISOString().slice(0, 10);

export default async function ContractsPage({ searchParams }: PageProps<"/contracts">) {
  const user = await requireUser();
  const scope = contractWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "current") as View;
  const page = pageNumber(sp.page);
  const canCreate = can(user, "contracts", "create");
  const [rows, settings, templates] = await Promise.all([
    db.contract.findMany({ where: scope, orderBy: [{ endDate: "asc" }, { id: "asc" }], include: { vendor: { select: { name: true } }, contractType: { select: { name: true } }, owner: { select: { name: true } } }, take: 1000 }),
    getSetting("operations"),
    canCreate ? db.contractTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  const now = new Date();
  const keep: Record<View, (s: ContractState) => boolean> = {
    current: (s) => s !== "EXPIRED" && s !== "CANCELED",
    ending: (s) => s === "EXPIRING",
    ended: (s) => s === "EXPIRED",
    canceled: (s) => s === "CANCELED",
    all: () => true,
  };
  // The views follow each contract's own reminder period, so they are filtered here and paged in memory.
  const shown = rows.map((c) => ({ c, state: contractState(c, now) })).filter((x) => keep[view](x.state));
  const pageRows = shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <ListScreen
      selector={<ViewSelector title={VIEWS[view]} label="Contract views" current={view} views={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: `/contracts?view=${v}` }))} />}
      toolbar={canCreate ? <NewSplitButton href="/contracts/new" label="New contract" templates={templates} templateHref={(id) => `/contracts/new?template=${encodeURIComponent(id)}`} /> : null}
      paging={<Paging total={shown.length} page={page} size={PAGE_SIZE} hrefFor={(n) => `/contracts?view=${view}&page=${n}`} />}
    >
      <Table flush head={["Number", "Name", "Vendor", "Type", "Ends", "Status", "Owner"]} empty="No contracts here.">
        {pageRows.map(({ c, state }) => (
          <tr key={c.id}>
            <Td className="whitespace-nowrap text-sd-label">
              {settings.contractPrefix}
              {c.number}
            </Td>
            <Td>
              <Link href={`/contracts/${c.id}`} className={rowTitleLink}>
                {c.name}
              </Link>
            </Td>
            <Td>{c.vendor?.name ?? "—"}</Td>
            <Td>{c.contractType?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">{c.endDate ? day(c.endDate) : "No end date"}</Td>
            <Td>
              <Badge color={CONTRACT_STATE_LABEL[state].color}>{CONTRACT_STATE_LABEL[state].label}</Badge>
            </Td>
            <Td>{c.owner?.name ?? "—"}</Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
