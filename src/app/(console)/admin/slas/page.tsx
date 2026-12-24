import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDuration } from "@/lib/time";

export default async function SlasPage({ searchParams }: PageProps<"/admin/slas">) {
  await requireAdmin("admin.automation");
  const sp = await searchParams;
  const kind = sp.kind === "SERVICE_REQUEST" ? "SERVICE_REQUEST" : "INCIDENT";
  const slas = await db.sla.findMany({
    where: { kind },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    // Phase 429: an SLA a service contract keeps for one of its priority targets says so.
    include: { site: true, ownerContract: { select: { id: true, number: true } }, _count: { select: { escalations: true } } },
  });
  const tab = (k: string, label: string) => (
    <Link
      href={`/admin/slas?kind=${k}`}
      className={`rounded-md px-3 py-1.5 text-sm ${k === kind ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
    >
      {label}
    </Link>
  );
  return (
    <div>
      <PageHeader
        title="Service level agreements"
        description="The first active SLA (by order) whose conditions match a new request applies to it."
        actions={<ButtonLink href={`/admin/slas/new?kind=${kind}`}>New SLA</ButtonLink>}
      />
      <div className="mb-4 flex gap-2">
        {tab("INCIDENT", "Incidents")}
        {tab("SERVICE_REQUEST", "Service requests")}
      </div>
      <Table head={["Order", "Name", "Site", "Response", "Resolution", "Escalations", "Status"]}>
        {slas.map((s) => (
          <tr key={s.id} className="hover:bg-slate-50">
            <Td>{s.sortOrder}</Td>
            <Td>
              <Link href={`/admin/slas/${s.id}`} className="font-medium text-indigo-700 hover:underline">
                {s.name}
              </Link>
              {s.ownerContract ? (
                <div className="text-xs text-slate-500" data-sla-owner>
                  Kept by service contract{" "}
                  <Link href={`/service-contracts/${s.ownerContract.id}`} className="text-indigo-700 hover:underline">
                    SC-{s.ownerContract.number}
                  </Link>
                  : for requests under it only, of either kind.
                </div>
              ) : s.description ? (
                <div className="text-xs text-slate-500">{s.description}</div>
              ) : null}
            </Td>
            <Td>{s.site?.name ?? "All sites"}</Td>
            <Td>{s.responseMinutes ? formatDuration(s.responseMinutes) : "—"}</Td>
            <Td>
              {formatDuration(s.resolutionMinutes)}
              {s.ignoreOperationalHours ? <span className="text-xs text-slate-500"> (24x7)</span> : null}
            </Td>
            <Td>{s._count.escalations}</Td>
            <Td>{s.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
