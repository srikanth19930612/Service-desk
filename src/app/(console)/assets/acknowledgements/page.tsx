import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Table, Td } from "@/components/ui";
import { assetWhereFor } from "@/lib/assets/scope";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";

const TABS = { PENDING: "Waiting", ACCEPTED: "Accepted", REJECTED: "Refused" } as const;
type Tab = keyof typeof TABS;

/** Every asset hand-over and what its assignee said, across the assets this person may see. */
export default async function AcknowledgementsPage({ searchParams }: PageProps<"/assets/acknowledgements">) {
  const user = await requireUser();
  const scope = assetWhereFor(user, "view");
  if (!scope) notFound();
  const sp = await searchParams;
  const tab: Tab = typeof sp.tab === "string" && sp.tab in TABS ? (sp.tab as Tab) : "PENDING";
  const [rows, counts] = await Promise.all([
    db.assetAcknowledgement.findMany({
      where: { status: tab, asset: scope },
      orderBy: { requestedAt: "desc" },
      take: 300,
      include: { asset: { select: { id: true, tag: true, name: true } }, user: { select: { name: true, email: true } } },
    }),
    db.assetAcknowledgement.groupBy({ by: ["status"], where: { asset: scope }, _count: { _all: true } }),
  ]);
  const countOf = (s: Tab) => counts.find((c) => c.status === s)?._count._all ?? 0;
  return (
    <div className="space-y-4">
      <Link href="/assets" className="text-sm text-indigo-700 hover:underline">
        ← Assets
      </Link>
      <PageHeader title="Asset acknowledgements" description="When an asset is handed to someone, they are asked to confirm they received it." />
      <nav className="flex gap-1 border-b border-slate-200 text-sm" aria-label="Acknowledgement status">
        {(Object.keys(TABS) as Tab[]).map((k) => (
          <Link
            key={k}
            href={`/assets/acknowledgements?tab=${k}`}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === k ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {TABS[k]} <span className="text-xs text-slate-400">{countOf(k)}</span>
          </Link>
        ))}
      </nav>
      <Table head={["Asset", "Given to", "Asked", "Answered", "Comment"]} empty="Nothing here.">
        {rows.map((a) => (
          <tr key={a.id}>
            <Td>
              <Link href={`/assets/${a.asset.id}`} className="text-indigo-700 hover:underline">
                {a.asset.tag}
              </Link>{" "}
              {a.asset.name}
            </Td>
            <Td>
              {a.user.name} <span className="text-xs text-slate-500">{a.user.email}</span>
            </Td>
            <Td className="whitespace-nowrap">{formatDateTime(a.requestedAt)}</Td>
            <Td className="whitespace-nowrap">{a.respondedAt ? formatDateTime(a.respondedAt) : ""}</Td>
            <Td>{a.comment ?? ""}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
