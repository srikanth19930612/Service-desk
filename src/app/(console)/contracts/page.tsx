import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { CONTRACT_STATE_LABEL, contractState, contractWhereFor, type ContractState } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";

const VIEWS = { current: "Current", ending: "Ending soon", ended: "Ended", all: "All" } as const;
type View = keyof typeof VIEWS;
const day = (d: Date) => d.toISOString().slice(0, 10);

export default async function ContractsPage({ searchParams }: PageProps<"/contracts">) {
  const user = await requireUser();
  const scope = contractWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "current") as View;
  const [rows, settings] = await Promise.all([
    db.contract.findMany({ where: scope, orderBy: { endDate: "asc" }, include: { vendor: { select: { name: true } }, contractType: { select: { name: true } }, owner: { select: { name: true } } }, take: 1000 }),
    getSetting("operations"),
  ]);
  const now = new Date();
  const keep: Record<View, (s: ContractState) => boolean> = {
    current: (s) => s !== "EXPIRED",
    ending: (s) => s === "EXPIRING",
    ended: (s) => s === "EXPIRED",
    all: () => true,
  };
  const shown = rows.map((c) => ({ c, state: contractState(c, now) })).filter((x) => keep[view](x.state));

  return (
    <div>
      <PageHeader
        title="Contracts"
        description="Vendor contracts and when they end. Owners get a reminder before the end date."
        actions={can(user, "contracts", "create") ? <ButtonLink href="/contracts/new">New contract</ButtonLink> : null}
      />
      <nav className="mb-4 flex gap-1 text-sm" aria-label="Contract views">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Link key={v} href={`/contracts?view=${v}`} className={`rounded-md px-2.5 py-1 ${v === view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}>
            {VIEWS[v]}
          </Link>
        ))}
      </nav>
      <Table head={["Number", "Name", "Vendor", "Type", "Ends", "Status", "Owner"]} empty="No contracts here.">
        {shown.map(({ c, state }) => (
          <tr key={c.id}>
            <Td className="whitespace-nowrap text-slate-500">
              {settings.contractPrefix}
              {c.number}
            </Td>
            <Td>
              <Link href={`/contracts/${c.id}`} className="font-medium text-indigo-700 hover:underline">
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
    </div>
  );
}
