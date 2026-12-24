import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, Button, ButtonLink, Card, Input, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { moneyFormatter } from "@/lib/money";
import { serviceContractWhereFor } from "@/lib/service-contracts/service";
import { KIND_SHORT, SERVICE_CONTRACT_STATE_LABEL, serviceContractRef, serviceContractState, visitState, type ServiceContractState } from "@/lib/service-contracts/terms";

const SHOWS = {
  current: { label: "Current", states: ["UPCOMING", "ACTIVE", "EXPIRING"] },
  ending: { label: "Ending soon", states: ["EXPIRING"] },
  ended: { label: "Ended or cancelled", states: ["EXPIRED", "CANCELED"] },
  all: { label: "All", states: ["UPCOMING", "ACTIVE", "EXPIRING", "EXPIRED", "CANCELED"] },
} as const satisfies Record<string, { label: string; states: readonly ServiceContractState[] }>;
type Show = keyof typeof SHOWS;

/** Phase 423: the contracts held with customers (AMC, CMC, O&M): terms, visits and what is ending. */
export default async function ServiceContractsPage({ searchParams }: PageProps<"/service-contracts">) {
  const user = await requireUser();
  const scope = serviceContractWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const show: Show = typeof sp.show === "string" && sp.show in SHOWS ? (sp.show as Show) : "current";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const has = { contains: q, mode: "insensitive" as const };
  const now = new Date();
  const [found, money] = await Promise.all([
    db.serviceContract.findMany({
      where: { AND: [scope, q ? { OR: [{ name: has }, { customerRef: has }, { customer: { name: has } }] } : {}] },
      orderBy: [{ endDate: "asc" }, { number: "asc" }],
      take: 2000,
      include: {
        customer: { select: { name: true } },
        owner: { select: { name: true } },
        visits: { select: { plannedFor: true, doneOn: true } },
        _count: { select: { requests: { where: { isDeleted: false, status: { statusType: { not: "COMPLETED" } } } } } },
      },
    }),
    moneyFormatter(),
  ]);
  const all = found.map((c) => {
    const visits = c.visits.map((v) => visitState(v, now));
    return { ...c, state: serviceContractState(c, now), done: visits.filter((v) => v === "DONE").length, missed: visits.filter((v) => v === "MISSED").length, due: visits.filter((v) => v === "DUE").length };
  });
  const inShow = (s: Show) => all.filter((c) => (SHOWS[s].states as readonly string[]).includes(c.state));
  const rows = inShow(show);
  const current = inShow("current");
  const tiles = [
    { label: "Current contracts", value: current.length },
    { label: "Ending soon", value: inShow("ending").length },
    { label: "Visits due this week", value: current.reduce((n, c) => n + c.due, 0) },
    { label: "Visits missed", value: current.reduce((n, c) => n + c.missed, 0) },
  ];
  const link = (s: Show) => `/service-contracts?show=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <div>
      <PageHeader
        back={{ href: "/operations", label: "Operations" }}
        title="Service contracts"
        description="The contracts you hold with customers: AMC, CMC, O&M. A request falls under the contract in force for its customer and site."
        actions={can(user, "contracts", "create") ? <ButtonLink href="/service-contracts/new">New contract</ButtonLink> : null}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-contract-tiles>
        {tiles.map((t) => (
          <Card key={t.label} className="p-4">
            <p className="text-xs font-semibold text-sd-muted">{t.label}</p>
            <p className="mt-1 text-2xl font-semibold text-sd-title">{t.value}</p>
          </Card>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav aria-label="Which contracts" className="flex flex-wrap gap-1">
          {(Object.keys(SHOWS) as Show[]).map((s) => (
            <Link
              key={s}
              href={link(s)}
              aria-current={s === show ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 text-[0.8125rem] font-medium ${s === show ? "bg-indigo-50 text-indigo-700" : "text-sd-text hover:bg-slate-100"}`}
            >
              {SHOWS[s].label} ({inShow(s).length})
            </Link>
          ))}
        </nav>
        <form action="/service-contracts" className="ml-auto flex items-center gap-2" role="search">
          <input type="hidden" name="show" value={show} />
          <Input name="q" defaultValue={q} placeholder="Contract or customer" aria-label="Find a contract" className="w-56" />
          <Button type="submit" variant="secondary">
            Find
          </Button>
        </form>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">
          {all.length === 0 && !q ? "No service contracts yet. Add the first one with New contract; it needs a customer." : "No contract matches."}
        </p>
      ) : (
        <Table head={["Contract", "Status", "Customer", "Term", "Value", "Visits", "Open requests", "Owner"]}>
          {rows.map((c) => (
            <tr key={c.id} className="hover:bg-slate-50" data-contract-row={c.number}>
              <Td>
                <span className="block min-w-48">
                  <Link href={`/service-contracts/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                    {c.name}
                  </Link>
                  <span className="block text-xs text-sd-muted">
                    {serviceContractRef(c.number)} · {KIND_SHORT[c.kind]}
                  </span>
                </span>
              </Td>
              <Td>
                <Badge color={SERVICE_CONTRACT_STATE_LABEL[c.state].color}>{SERVICE_CONTRACT_STATE_LABEL[c.state].label}</Badge>
              </Td>
              <Td>{c.customer.name}</Td>
              <Td>
                <span className="block whitespace-nowrap">{dayText(c.startDate)}</span>
                <span className="block whitespace-nowrap text-sd-muted">to {dayText(c.endDate)}</span>
              </Td>
              <Td>{c.value !== null ? money(c.value) : "—"}</Td>
              <Td>
                {c.visits.length ? (
                  <>
                    <span className="block whitespace-nowrap">
                      {c.done} of {c.visits.length} done
                    </span>
                    {c.missed ? <span className="block whitespace-nowrap font-semibold text-red-700">{c.missed} missed</span> : null}
                  </>
                ) : (
                  "—"
                )}
              </Td>
              <Td>{c._count.requests}</Td>
              <Td>{c.owner?.name ?? "—"}</Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}