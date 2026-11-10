import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function BusinessRulesPage() {
  await requireAdmin("admin.automation");
  const rules = await db.businessRule.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { site: true } });
  return (
    <div>
      <PageHeader
        title="Business rules"
        description="Automatically route and update requests when they are created or edited. Rules run in order."
        actions={<ButtonLink href="/admin/business-rules/new">New rule</ButtonLink>}
      />
      <Table head={["Order", "Rule", "Applies to", "Runs on", "Cascade", "Status"]} empty="No rules yet.">
        {rules.map((r) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <Td>{r.sortOrder}</Td>
            <Td>
              <Link href={`/admin/business-rules/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
              {r.description ? <div className="text-xs text-slate-500">{r.description}</div> : null}
            </Td>
            <Td>
              {r.kind === "INCIDENT" ? "Incidents" : r.kind === "SERVICE_REQUEST" ? "Service requests" : "All requests"}
              {r.site ? ` · ${r.site.name}` : ""}
            </Td>
            <Td>{[r.onCreate && "create", r.onUpdate && "edit"].filter(Boolean).join(" and ")}</Td>
            <Td>{r.cascade ? "On" : "Off"}</Td>
            <Td>{r.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
