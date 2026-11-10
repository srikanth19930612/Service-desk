import { moneyFormatter } from "@/lib/money";
import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function PurchaseApprovalsAdmin() {
  await requireAdmin("admin.assets");
  const [levels, users] = await Promise.all([
    db.purchaseApprovalLevel.findMany({ orderBy: [{ minTotal: "asc" }, { sortOrder: "asc" }] }),
    db.user.findMany({ where: { userType: "TECHNICIAN" }, select: { id: true, name: true } }),
  ]);
  const money = await moneyFormatter();
  const names = (ids: string[]) => (ids.length ? ids.map((id) => users.find((u) => u.id === id)?.name ?? "Unknown").join(", ") : "Anyone who may approve purchases");
  return (
    <div>
      <PageHeader
        title="Purchase approval levels"
        description="An order needs every active level whose minimum its total reaches, lowest first. With no levels, anyone who may approve purchases approves in one step."
        actions={<ButtonLink href="/admin/purchase-approvals/new">New level</ButtonLink>}
      />
      <Table head={["Level", "Orders from", "Approvers", ""]} empty="No levels: orders need one approval.">
        {levels.map((l) => (
          <tr key={l.id}>
            <Td>
              <Link href={`/admin/purchase-approvals/${l.id}`} className="font-medium text-indigo-700 hover:underline">
                {l.name}
              </Link>
            </Td>
            <Td className="tabular-nums">{money(l.minTotal)}</Td>
            <Td>{names(l.approverIds)}</Td>
            <Td>{l.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
